const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const sharp = require('sharp');
const { providers, createSecretStore, validateConnection, providerIdentity, customProvider, oauthSetting, normalizeCustomProvider, customProviderSlug, providerBrand } = require('./oauth-providers');
const { binding } = require('./two-factor');
const { credentialBinding, persistAuthenticatedSession } = require('./session-security');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const save = session => new Promise((resolve, reject) => session.save(error => error ? reject(error) : resolve()));
const regenerate = session => new Promise((resolve, reject) => session.regenerate(error => error ? reject(error) : resolve()));
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const { requireAccountPermission } = require('./account-permissions');

const { TIME_ZONES } = require('./backup/backup-cron');
const { notificationColumns } = require('./profile-notifications');

const readProviderConfig = value => typeof value === 'string' ? JSON.parse(value) : value ?? null;

function registerProfileRoutes(app, deps) {
  const { pool, query, auth, canUser, limiter, requirePermission, sessionSecret, baseUrl, bcrypt, token, userView, publicUserView, invalidateUserSessions, notifySuccessfulLogin, enqueueMail, emailTemplate, mediaRoot, verifyCaptcha, activeLanguages } = deps;
  const secrets = createSecretStore(sessionSecret);
  const resolveIdentity = deps.resolveIdentity || providerIdentity;
  const wrap = callback => (req, res, next) => Promise.resolve(callback(req, res)).catch(error => {
    if (error.code === 'ER_DUP_ENTRY' || String(error.code).startsWith('SQLITE_CONSTRAINT')) error = fail('That username, email or connection is already in use.');
    next(error);
  });
  const user = async req => (await query('SELECT * FROM users WHERE id=?', [req.session.user.id]))[0];
  const passwordCheck = async (req, account) => {
    const password = String(req.body.password || '');
    if (!password || Buffer.byteLength(password, 'utf8') > 72 || !(await bcrypt.compare(password, account.password_hash))) throw fail('The current password is incorrect.', 403);
  };
  const ensureProfile = async id => query('INSERT IGNORE INTO user_profiles (user_id) VALUES (?)', [id]);
  const removeManagedAvatar = async avatar => {
    const match = /^\/media\/([A-Za-z0-9_-]{16}|[a-f0-9-]{36}|avatar_[1-9]\d{0,14})\.(?:png|jpg|gif|webp)$/.exec(avatar || '');
    if (!match) return;
    if ((await query('SELECT user_id FROM user_profiles WHERE avatar=? LIMIT 1', [avatar])).length) return;
    const directory = !avatar.startsWith('/media/avatar_') && path.basename(mediaRoot) === 'avatars'
      ? path.join(path.dirname(mediaRoot), 'wiki-posts') : mediaRoot;
    try { await fs.promises.unlink(path.join(directory, avatar.slice('/media/'.length))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  };
  const noStore = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };
  app.use('/api/profile', noStore);
  app.use('/api/admin/connections', noStore);

  const catalog = async () => {
    const configured = await query('SELECT provider,client_id AS clientId,redirect_uri AS redirectUri FROM oauth_connections ORDER BY provider');
    const settings = configured.some(row => customProvider(row.provider))
      ? await query("SELECT setting_key,setting_value FROM settings WHERE setting_key LIKE 'oauth_custom-%'") : [];
    const byKey = new Map(settings.map(row => [row.setting_key, row.setting_value]));
    return configured.flatMap(row => {
      const stored = byKey.get(oauthSetting(row.provider));
      const config = Object.hasOwn(providers, row.provider) ? providers[row.provider] : (customProvider(row.provider) && readProviderConfig(stored));
      return config ? [{ ...row, name: config.name, ...(customProvider(row.provider) ? { customConfig: config } : {}) }] : [];
    });
  };
  const configFor = async provider => {
    if (Object.hasOwn(providers, provider)) return providers[provider];
    if (!customProvider(provider)) return null;
    const [row] = await query('SELECT setting_value FROM settings WHERE setting_key=?', [oauthSetting(provider)]);
    return readProviderConfig(row?.setting_value);
  };
  const fingerprint = (connection, config) => digest(JSON.stringify([connection.client_id, connection.secret_ciphertext, connection.redirect_uri, config]));
  const primary = async req => { const account = await user(req); return Boolean(account?.is_primary_admin); };
  app.get('/api/auth/connections', noStore, wrap(async (req, res) => {
    res.json({ connections: (await catalog()).map(({ provider, name, customConfig }) => ({ provider, name, ...providerBrand(customConfig) })) });
  }));
  app.get('/api/admin/connections', auth, requirePermission('connections.manage'), wrap(async (req, res) => {
    const connections = await catalog();
    const available = [...Object.entries(providers), ...connections.filter(row => row.customConfig).map(row => [row.provider, row.customConfig])];
    res.json({ connections, customAllowed: await primary(req), providers: available.map(([provider, config]) => ({ provider, name: config.name, redirectUri: new URL(`/auth/oauth/${provider}/callback`, baseUrl(req)).href })) });
  }));
  app.put('/api/admin/connections/:provider', auth, limiter, requirePermission('connections.manage'), wrap(async (req, res) => {
    const { provider } = req.params;
    const custom = customProvider(provider);
    if (custom && !await primary(req)) throw fail('Only the primary administrator can configure custom providers.', 403);
    const config = custom ? normalizeCustomProvider(req.body) : null;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[existing]] = await conn.execute('SELECT client_id,secret_ciphertext FROM oauth_connections WHERE provider=? FOR UPDATE', [provider]);
      if (custom && req.body.create === true && existing) throw fail('That provider slug is already in use.', 409);
      if (custom && !existing && provider !== 'custom-' + customProviderSlug(config.name))
        throw fail('The provider slug must be generated from its name.');
      if (existing && req.body.clientId !== existing.client_id && !req.body.clientSecret) throw fail('Enter the Client Secret when changing Client ID.');
      const input = validateConnection({ ...req.body, provider }, baseUrl(req), existing?.secret_ciphertext);
      if (custom && existing) {
        const [[stored]] = await conn.execute('SELECT setting_value FROM settings WHERE setting_key=?', [oauthSetting(provider)]);
        const previous = readProviderConfig(stored?.setting_value);
        if (previous && (input.clientId !== existing.client_id || ['authorize','token','user','subjectField'].some(field => previous[field] !== config[field]))) {
          const [[linked]] = await conn.execute('SELECT user_id FROM oauth_identities WHERE provider=? LIMIT 1', [provider]);
          if (linked) throw fail('Remove existing account links before changing the provider identity settings.', 409);
        }
      }
      const encrypted = input.secret ? secrets.encrypt(input.secret) : existing.secret_ciphertext;
      await conn.execute('INSERT INTO oauth_connections (provider,client_id,secret_ciphertext,redirect_uri) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE client_id=VALUES(client_id),secret_ciphertext=VALUES(secret_ciphertext),redirect_uri=VALUES(redirect_uri)', [input.provider, input.clientId, encrypted, input.redirectUri]);
      if (custom) await conn.execute('INSERT INTO settings (setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)', [oauthSetting(provider), JSON.stringify(config)]);
      await conn.commit();
    } catch (error) { await conn.rollback().catch(() => {}); throw error; }
    finally { conn.release(); }
    res.json({ ok: true });
  }));
  app.delete('/api/admin/connections/:provider', auth, limiter, requirePermission('connections.manage'), wrap(async (req, res) => {
    if (customProvider(req.params.provider) && !await primary(req)) throw fail('Only the primary administrator can remove custom providers.', 403);
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query('SELECT provider FROM oauth_connections WHERE provider=? FOR UPDATE', [req.params.provider]);
      await connection.execute('DELETE FROM oauth_identities WHERE provider=?', [req.params.provider]);
      await connection.execute('DELETE FROM oauth_connections WHERE provider=?', [req.params.provider]);
      if (customProvider(req.params.provider)) await connection.execute('DELETE FROM settings WHERE setting_key=?', [oauthSetting(req.params.provider)]);
      await connection.commit();
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
    res.json({ ok: true });
  }));

  app.get('/api/profile', auth, wrap(async (req, res) => {
    const account = await user(req);
    await ensureProfile(account.id);
    const [profile] = await query(`SELECT full_name AS fullName,avatar,preferred_language AS preferredLanguage,time_zone AS timeZone,
      login_notifications AS loginNotifications,follower_notifications AS followerNotifications,
      feed_post_notifications AS feedPostNotifications,feed_reply_notifications AS feedReplyNotifications
      FROM user_profiles WHERE user_id=?`, [account.id]);
    for (const key of Object.keys(notificationColumns)) profile[key] = Boolean(Number(profile[key]));
    const [usernameChange]=await query('SELECT changed_at FROM profile_username_changes WHERE user_id=?',[account.id]);
    profile.usernameChangeAvailableAt=usernameChange?Number(usernameChange.changed_at)+30*86400000:null;
    const linked = await query('SELECT provider,display_name AS displayName FROM oauth_identities WHERE user_id=?', [account.id]);
    const configured = await catalog();
    res.json({ user: { ...await publicUserView(account), createdAt: account.created_at }, profile, timeZones: TIME_ZONES, connections: configured.map(row => ({ provider: row.provider, name: row.name, ...providerBrand(row.customConfig), linked: linked.find(item => item.provider === row.provider) || null })) });
  }));
  app.put('/api/profile', auth, limiter, wrap(async (req, res) => {
    const username = String(req.body.username || '').trim(), fullName = String(req.body.fullName || '').trim(), language = String(req.body.preferredLanguage || '');
    if (!/^[\p{L}\p{N}_-]{2,60}$/u.test(username) || !/^[\p{L}\p{M} ]{0,120}$/u.test(fullName) || !(await activeLanguages()).includes(language)) throw fail('Check your username, full name and preferred language.');
    const timeZone = req.body.timeZone;
    if (timeZone !== undefined && timeZone !== null && !TIME_ZONES.includes(timeZone)) throw fail('Invalid time zone.');
    const [mayChangeUsername, mayChangeFullName] = await Promise.all([
      canUser(req.session.user.id, 'account.username'), canUser(req.session.user.id, 'account.full_name'),
    ]);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [currentUsers]=await conn.execute('SELECT username FROM users WHERE id=? FOR UPDATE',[req.session.user.id]);
      if(!currentUsers[0])throw fail('Account not found.',404);
      const usernameChanged=currentUsers[0].username!==username;
      if (!mayChangeUsername && usernameChanged) throw fail('Your role does not allow this account change.', 403);
      if (!mayChangeFullName) {
        const [[profile]] = await conn.execute('SELECT full_name FROM user_profiles WHERE user_id=? FOR UPDATE', [req.session.user.id]);
        if ((profile?.full_name || '') !== fullName) throw fail('Your role does not allow this account change.', 403);
      }
      if(usernameChanged){
        const [changes]=await conn.execute('SELECT changed_at FROM profile_username_changes WHERE user_id=?',[req.session.user.id]);
        if(changes[0]&&Number(changes[0].changed_at)+30*86400000>Date.now())throw fail('You can change your username once every 30 days.',409);
      }
      const [taken] = await conn.execute('SELECT id FROM users WHERE LOWER(username)=LOWER(?) AND id<>? LIMIT 1', [username, req.session.user.id]);
      if (taken.length) throw fail('That username is already in use.');
      await conn.execute('UPDATE users SET username=? WHERE id=?', [username, req.session.user.id]);
      if(usernameChanged)await conn.execute('INSERT INTO profile_username_changes (user_id,changed_at) VALUES (?,?) ON DUPLICATE KEY UPDATE changed_at=VALUES(changed_at)',[req.session.user.id,Date.now()]);
      await conn.execute('INSERT INTO user_profiles (user_id,full_name,preferred_language) VALUES (?,?,?) ON DUPLICATE KEY UPDATE full_name=VALUES(full_name),preferred_language=VALUES(preferred_language)', [req.session.user.id, fullName, language]);
      if (timeZone !== undefined) {
        await conn.execute('UPDATE user_profiles SET time_zone=? WHERE user_id=?', [timeZone, req.session.user.id]);
      }
      await conn.commit();
    } catch (error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
    req.session.user.username = username;
    await save(req.session);
    const [change]=await query('SELECT changed_at FROM profile_username_changes WHERE user_id=?',[req.session.user.id]);
    res.json({ ok: true, usernameChangeAvailableAt:change?Number(change.changed_at)+30*86400000:null });
  }));
  app.put('/api/profile/notifications', auth, limiter, wrap(async (req, res) => {
    const edits = Object.entries(req.body || {});
    if (!edits.length || edits.some(([key, enabled]) => !Object.hasOwn(notificationColumns, key) || typeof enabled !== 'boolean'))
      throw fail('Choose a notification preference.');
    await ensureProfile(req.session.user.id);
    const assignments = edits.map(([key]) => notificationColumns[key] + '=?').join(',');
    await query('UPDATE user_profiles SET ' + assignments + ' WHERE user_id=?', [...edits.map(([, enabled]) => Number(enabled)), req.session.user.id]);
    res.json({ ok: true });
  }));
  const avatarUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 } }).single('avatar');
  app.post('/api/profile/avatar', auth, limiter, (req, _res, next) => requireAccountPermission(canUser, req.session.user.id, 'avatar').then(() => next(), next), (req, res, next) => avatarUpload(req, res, error => {
    if (error) return res.status(400).json({ error: 'Choose one JPEG or PNG image, up to 2 MB.' });
    next();
  }), wrap(async (req, res) => {
    if (!req.file || !['image/jpeg', 'image/png'].includes(req.file.mimetype)) throw fail('Choose a JPEG or PNG image.');
    let buffer;
    try {
      const image = sharp(req.file.buffer, { limitInputPixels: 16000000, animated: false });
      const metadata = await image.metadata();
      if (!['jpeg', 'png'].includes(metadata.format)) throw fail('Invalid image.');
      buffer = await image.rotate().resize(256, 256, { fit: 'cover' }).png().toBuffer();
    } catch { throw fail('The image could not be processed.'); }
    const filename = `avatar_${req.session.user.id}.png`;
    await require('./media/upload-storage').writeImage(mediaRoot, filename, buffer, { replace: true });
    await ensureProfile(req.session.user.id);
    const avatar = `/media/${filename}`;
    const [existing] = await query('SELECT avatar FROM user_profiles WHERE user_id=?', [req.session.user.id]);
    await query('UPDATE user_profiles SET avatar=? WHERE user_id=?', [avatar, req.session.user.id]);
    if (existing?.avatar !== avatar) await removeManagedAvatar(existing?.avatar);
    res.json({ avatar, revision: crypto.randomBytes(8).toString('hex') });
  }));
  app.delete('/api/profile/avatar', auth, limiter, wrap(async (req, res) => {
    await ensureProfile(req.session.user.id);
    const [profile] = await query('SELECT avatar FROM user_profiles WHERE user_id=?', [req.session.user.id]);
    await query('UPDATE user_profiles SET avatar=? WHERE user_id=?', ['', req.session.user.id]);
    await removeManagedAvatar(profile?.avatar);
    res.json({ avatar: '' });
  }));
  app.post('/api/profile/email', auth, limiter, wrap(async (req, res) => {
    await requireAccountPermission(canUser, req.session.user.id, 'email');
    const account = await user(req); await passwordCheck(req, account);
    const email = String(req.body.email || '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email === account.email.toLowerCase()) throw fail('Enter a different valid email address.');
    const [taken] = await query('SELECT id FROM users WHERE LOWER(email)=LOWER(?)', [email]);
    if (taken) throw fail('This email address is unavailable.');
    const raw = token(), link = new URL('/settings/settings', baseUrl(req));
    link.searchParams.set('email-token', raw);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.execute('INSERT INTO profile_email_changes (user_id,email,token_hash,expires_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE email=VALUES(email),token_hash=VALUES(token_hash),expires_at=VALUES(expires_at)', [account.id, email, digest(raw), Date.now() + 3600000]);
      await enqueueMail(email, 'Confirm your new email address', emailTemplate('email_change_confirmation.html', {
        username: account.username,
        new_email: email,
        confirmation_link: link.href,
      }), conn);
      await enqueueMail(account.email, 'Email change requested', emailTemplate('email_change_requested.html', {
        username: account.username,
        current_email: account.email,
        new_email: email,
      }), conn);
      await conn.commit();
    } catch (error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
    res.json({ ok: true });
  }));
  app.post('/api/profile/email/confirm', auth, limiter, wrap(async (req, res) => {
    await requireAccountPermission(canUser, req.session.user.id, 'email');
    const raw = String(req.body.token || '');
    if (!raw || raw.length > 200) throw fail('The confirmation link has expired or is invalid.');
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute('SELECT email,token_hash,expires_at FROM profile_email_changes WHERE user_id=? FOR UPDATE', [req.session.user.id]);
      const entry = rows[0];
      if (!entry || entry.expires_at <= Date.now() || entry.token_hash !== digest(raw)) throw fail('The confirmation link has expired or is invalid.');
      await conn.execute('UPDATE users SET email=?,verified_at=CURRENT_TIMESTAMP WHERE id=?', [entry.email, req.session.user.id]);
      await conn.execute(
        "UPDATE account_tokens SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND purpose='reset' AND used_at IS NULL",
        [req.session.user.id],
      );
      await conn.execute('DELETE FROM profile_email_changes WHERE user_id=?', [req.session.user.id]);
      await conn.commit();
    } catch (error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
    await invalidateUserSessions(req.session.user.id);
    await new Promise((resolve, reject) => req.session.destroy(error => error ? reject(error) : resolve()));
    res.json({ ok: true });
  }));

  const start = mode => wrap(async (req, res) => {
    const provider = req.params.provider;
    const config = await configFor(provider);
    if (!config) throw fail('Connection unavailable.', 404);
    let accountBinding = null;
    if (mode === 'link') {
      await requireAccountPermission(canUser, req.session.user.id, 'connections');
      const account = await user(req);
      await passwordCheck(req, account);
      if (!account.verified_at || account.must_change_password) throw fail('Complete account verification before linking.', 403);
      accountBinding = binding(account);
    }
    else {
      if (req.session.user) throw fail('Sign out before starting a new login.');
      if (!(await verifyCaptcha(req, 'login'))) throw fail('Complete the CAPTCHA verification.');
    }
    const rememberMe = mode === 'login' && req.body?.rememberMe === true;
    const [connection] = await query('SELECT * FROM oauth_connections WHERE provider=?', [provider]);
    if (!connection) throw fail('Connection unavailable.', 404);
    const state = crypto.randomBytes(32).toString('base64url'), verifier = crypto.randomBytes(32).toString('base64url');
    req.session.oauthPending = { provider, state, verifier, mode, userId: req.session.user?.id || null, accountBinding, rememberMe, fingerprint: fingerprint(connection, config), expires: Date.now() + 600000 };
    await save(req.session);
    const url = new URL(config.authorize);
    for (const [key, value] of Object.entries({ client_id: connection.client_id, redirect_uri: connection.redirect_uri, response_type: 'code', scope: config.scope, state })) url.searchParams.set(key, value);
    if (config.pkce) {
      url.searchParams.set('code_challenge', crypto.createHash('sha256').update(verifier).digest('base64url'));
      url.searchParams.set('code_challenge_method', 'S256');
    }
    res.json({ url: url.href });
  });
  app.post('/api/profile/connections/:provider/start', auth, limiter, start('link'));
  app.post('/api/auth/oauth/:provider/start', limiter, start('login'));
  app.get('/auth/oauth/:provider/callback', noStore, (req, res) => {
    if (!Object.hasOwn(providers, req.params.provider) && !customProvider(req.params.provider)) return res.sendStatus(404);
    // Load a same-origin document before completion so Strict session cookies remain protected.
    res.set('Referrer-Policy', 'no-referrer').type('html').send(require('./public-frontend').wikiDocument());
  });
  app.get('/auth/oauth/:provider/finish', limiter, noStore, wrap(async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer');
    const pending = req.session.oauthPending;
    delete req.session.oauthPending;
    await save(req.session);
    const state = String(req.query.state || ''), code = String(req.query.code || '');
    if (!pending || pending.expires < Date.now() || pending.provider !== req.params.provider || !state || Buffer.byteLength(state) !== Buffer.byteLength(pending.state) || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(pending.state)) || !code || code.length > 4096 || req.query.error)
      return res.redirect(303, '/login?notice=oauth-failed');
    const [connection] = await query('SELECT * FROM oauth_connections WHERE provider=?', [pending.provider]);
    const config = await configFor(pending.provider);
    if (!config || !connection || pending.fingerprint !== fingerprint(connection, config)) return res.redirect(303, '/login?notice=oauth-failed');
    let identity;
    try { identity = await resolveIdentity(pending.provider, customProvider(pending.provider) ? { ...connection, customConfig: config } : connection, code, pending.verifier, secrets.decrypt(connection.secret_ciphertext)); }
    catch { return res.redirect(303, pending.mode === 'link' ? '/settings/connections?notice=oauth-failed' : '/login?notice=oauth-failed'); }
    if (pending.mode === 'link') {
      if (!req.session.user || req.session.user.id !== pending.userId) return res.redirect(303, '/login?notice=oauth-failed');
      await requireAccountPermission(canUser, req.session.user.id, 'connections');
      const account = await user(req);
      if (!account?.verified_at || account.must_change_password || pending.accountBinding !== binding(account)) throw fail('Your account security changed. Start again.', 403);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[current]] = await conn.execute('SELECT * FROM oauth_connections WHERE provider=? FOR UPDATE', [pending.provider]);
        const [[stored]] = customProvider(pending.provider)
          ? await conn.execute('SELECT setting_value FROM settings WHERE setting_key=?', [oauthSetting(pending.provider)])
          : [[]];
        const latest = customProvider(pending.provider) ? readProviderConfig(stored?.setting_value) : config;
        if (!current || !latest || fingerprint(current, latest) !== pending.fingerprint) throw fail('Connection configuration changed. Start again.');
        await conn.execute('INSERT INTO oauth_identities (provider,subject,user_id,display_name) VALUES (?,?,?,?)', [pending.provider, identity.subject, account.id, identity.displayName]);
        await conn.commit();
      } catch (error) { await conn.rollback(); if (error.code === 'ER_DUP_ENTRY' || String(error.code).startsWith('SQLITE_CONSTRAINT')) return res.redirect(303, '/settings/connections?notice=oauth-failed'); throw error; }
      finally { conn.release(); }
      return res.redirect(303, '/settings/connections');
    }
    if (customProvider(pending.provider)) {
      const [[current], latest] = await Promise.all([
        query('SELECT * FROM oauth_connections WHERE provider=?', [pending.provider]), configFor(pending.provider),
      ]);
      if (!current || !latest || fingerprint(current, latest) !== pending.fingerprint)
        return res.redirect(303, '/login?notice=oauth-failed');
    }
    const [account] = await query('SELECT u.* FROM users u JOIN oauth_identities i ON i.user_id=u.id WHERE i.provider=? AND i.subject=?', [pending.provider, identity.subject]);
    if (!account || !account.verified_at || account.must_change_password) return res.redirect(303, '/login?notice=oauth-unlinked');
    await query('UPDATE oauth_identities SET display_name=? WHERE provider=? AND subject=? AND user_id=?', [identity.displayName, pending.provider, identity.subject, account.id]);
    await regenerate(req.session);
    req.session.rememberMe = pending.rememberMe === true;
    req.session.csrfToken = token();
    if (account.two_factor_secret) req.session.pendingTwoFactor = { id: account.id, binding: binding(account), expires: Date.now() + 600000 };
    else {
      req.session.user = userView(account);
      req.session.credentialBinding = credentialBinding(account.id, account.password_hash);
      req.session.authenticatedAt = Date.now();
      persistAuthenticatedSession(req.session);
      notifySuccessfulLogin(account, req);
    }
    await save(req.session);
    res.redirect(303, account.two_factor_secret ? '/two-factor' : '/');
  }));
  app.delete('/api/profile/connections/:provider', auth, limiter, wrap(async (req, res) => {
    await passwordCheck(req, await user(req));
    await query('DELETE FROM oauth_identities WHERE user_id=? AND provider=?', [req.session.user.id, req.params.provider]);
    res.json({ ok: true });
  }));
}
module.exports = { registerProfileRoutes };
