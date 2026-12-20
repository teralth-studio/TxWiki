const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const session = require('express-session');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SqlitePool } = require('../../scripts/database');
const { ensureProfileSchema } = require('../../scripts/profile-schema');
const { registerProfileRoutes } = require('../../scripts/profile-routes');
const { createSecretStore, validateConnection, providerIdentity } = require('../../scripts/oauth-providers');

test('OAuth configuration validates callback origin and encrypts secrets with authenticated encryption', async () => {
  const store = createSecretStore('test-secret'), encrypted = store.encrypt('client-secret');
  assert.equal(store.decrypt(encrypted), 'client-secret');
  assert.ok(!encrypted.includes('client-secret'));
  assert.throws(() => createSecretStore('wrong-key').decrypt(encrypted));
  for (const redirectUri of ['https://evil.test/auth/oauth/google/callback', 'https://wiki.test/auth/oauth/discord/callback', 'javascript:alert(1)'])
    assert.throws(() => validateConnection({ provider: 'google', clientId: 'id', clientSecret: 'secret', redirectUri }, 'https://wiki.test'));
  assert.equal(validateConnection({ provider: 'google', clientId: 'id', clientSecret: 'secret' }, 'https://wiki.test').redirectUri, 'https://wiki.test/auth/oauth/google/callback');
  const calls = [];
  const identity = await providerIdentity('github', { client_id: 'id', redirect_uri: 'https://wiki.test/auth/oauth/github/callback' }, 'code', 'verifier', 'secret', async (url, options) => {
    calls.push([url, options]);
    return { ok: true, json: async () => calls.length === 1 ? { access_token: 'token' } : { id: 42, login: 'linked-user', name: 'Display name is not a username' } };
  });
  assert.deepEqual(identity, { subject: '42', displayName: 'linked-user' });
  assert.equal(calls[0][1].body.get('code_verifier'), 'verifier');
  assert.equal(calls[1][0], 'https://api.github.com/user');
  assert.ok(calls.every(([, options]) => options.redirect === 'error'));
});

test('OAuth account labels use Google email and Discord username without retaining tokens', async()=>{
  for(const [provider,source,expected]of [
    ['google',{sub:'google-id',email:'actual@gmail.test',name:'Display Name'},'actual@gmail.test'],
    ['discord',{id:'123',username:'discord_user',global_name:'Display Name'},'discord_user'],
  ]){
    let calls=0;
    const identity=await providerIdentity(provider,{client_id:'id',redirect_uri:'https://wiki.test/callback'},'code','verifier','secret',async()=>({ok:true,json:async()=>++calls===1?{access_token:'private-token'}:source}));
    assert.equal(identity.displayName,expected);assert.equal(identity.subject,source.sub||source.id);
    assert.ok(!JSON.stringify(identity).includes('private-token'));
  }
});

for (const decodedSettings of [false, true]) test(
  'profile routes handle ' + (decodedSettings ? 'decoded MySQL JSON' : 'SQLite JSON text') + ' and enforce account ownership',
  async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-profile-test-'));
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-avatar-'));
  const pool = new SqlitePool(path.join(directory, 'test.sqlite')), secret = 'test-session-secret-test-session-secret';
  t.after(() => pool.end());
  await pool.query('CREATE TABLE users (id INTEGER PRIMARY KEY,username TEXT UNIQUE,email TEXT UNIQUE,password_hash TEXT,role TEXT,verified_at TEXT,must_change_password INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,two_factor_secret TEXT,is_primary_admin INTEGER NOT NULL DEFAULT 0)');
  await pool.execute('INSERT INTO users (id,username,email,password_hash,role,verified_at) VALUES (1,?,?,?,?,CURRENT_TIMESTAMP)', ['alice', 'alice@example.test', 'hash', 'administrator']);
  await pool.execute('INSERT INTO users (id,username,email,password_hash,role,verified_at) VALUES (2,?,?,?,?,CURRENT_TIMESTAMP)', ['bob', 'bob@example.test', 'hash', 'user']);
  await pool.query('CREATE TABLE settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL)');
  await pool.query('CREATE TABLE account_tokens (user_id INTEGER NOT NULL, purpose TEXT NOT NULL, used_at TEXT)');
  await pool.query('UPDATE users SET is_primary_admin=1 WHERE id=1');
  if (decodedSettings) {
    await pool.query(`CREATE TABLE user_profiles (
      user_id BIGINT PRIMARY KEY,full_name VARCHAR(120) NOT NULL DEFAULT '',avatar VARCHAR(255) NOT NULL DEFAULT '',
      preferred_language VARCHAR(20) NOT NULL DEFAULT 'en',login_notifications INT NOT NULL DEFAULT 1
    )`);
  }
  await ensureProfileSchema(pool); await ensureProfileSchema(pool);
  const decodeSettings = rows => decodedSettings && Array.isArray(rows)
    ? rows.map(row => typeof row.setting_value === 'string'
      ? { ...row, setting_value: JSON.parse(row.setting_value) }
      : row)
    : rows;
  const query = async (sql, params = []) => decodeSettings((await pool.execute(sql, params))[0]);
  const getConnection = pool.getConnection.bind(pool);
  pool.getConnection = async () => {
    const conn = await getConnection();
    const execute = conn.execute.bind(conn);
    conn.execute = async (sql, params) => {
      const [rows, fields] = await execute(sql, params);
      return [decodeSettings(rows), fields];
    };
    return conn;
  };
  const app = express(); app.use(express.json()); app.use(session({ secret, resave: false, saveUninitialized: false }));
  app.post('/test/session/:id', (req, res) => { req.session.user = { id: Number(req.params.id) }; res.json({ ok: true }); });
  const auth = (req, res, next) => req.session.user ? next() : res.sendStatus(401);
  let subject = 'google-alice', exchanges = 0, lastToken;
  const queuedMails = [];
  const revoked = new Set();
  app.get('/test/state', (req, res) => res.json({
    user: req.session.user || null,
    pending: Boolean(req.session.pendingTwoFactor),
    rememberMe: req.session.rememberMe === true,
  }));
  app.post('/test/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
  registerProfileRoutes(app, {
    pool, query, auth, canUser: async (_userId, permission) => !revoked.has(permission), limiter: (req, res, next) => next(), requirePermission: () => (req, res, next) => req.session.user.id === 1 ? next() : res.sendStatus(403), sessionSecret: secret,
    baseUrl: () => 'https://wiki.test', bcrypt: { compare: async value => value === 'correct' }, token: () => (lastToken = crypto.randomBytes(32).toString('hex')),
    userView: row => ({ id: row.id, username: row.username }), publicUserView: async row => ({ id: row.id, username: row.username, email: row.email }), invalidateUserSessions: async () => {}, notifySuccessfulLogin: () => {}, enqueueMail: async (...mail) => { queuedMails.push(mail); },
    emailTemplate: (name, values) => ({ template: name, values, text: Object.values(values).join('\n') }),
    mediaRoot, verifyCaptcha: async () => true, activeLanguages: async () => ['en', 'es'],
    resolveIdentity: async () => { exchanges++; return { subject, displayName: 'Alice at Google' }; },
  });
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const request = async (url, method = 'GET', body) => {
    const response = await fetch(origin + url, { method, redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return response;
  };
  assert.equal((await request('/api/profile')).status, 401);
  assert.equal((await request('/api/profile/avatar', 'DELETE')).status, 401);
  await request('/test/session/1', 'POST');
  assert.equal((await request('/api/admin/connections/google', 'PUT', { clientId: 'google-id', clientSecret: 'private-secret', redirectUri: 'https://wiki.test/auth/oauth/google/callback' })).status, 200);
  const listed = await (await request('/api/admin/connections')).text();
  assert.ok(!listed.includes('private-secret') && !listed.includes('secret_ciphertext'));
  const rows = await query('SELECT secret_ciphertext FROM oauth_connections'); assert.ok(!rows[0].secret_ciphertext.includes('private-secret'));
  const profileResponse = await request('/api/profile', 'PUT', { username: 'alice-new', fullName: 'Alice Person', preferredLanguage: 'es' });
  assert.equal(profileResponse.status, 200, await profileResponse.text());
  assert.equal((await query('SELECT username FROM users WHERE id=1'))[0].username, 'alice-new');
  assert.equal((await query('SELECT username FROM users WHERE id=2'))[0].username, 'bob');
  assert.equal((await (await request('/api/profile')).json()).profile.timeZone, null);
  const accountOptions = { username: 'alice-new', fullName: 'Alice Person', preferredLanguage: 'es' };
  assert.equal((await request('/api/profile','PUT',{ ...accountOptions, timeZone: 'Bad/Zone' })).status, 400);
  assert.equal((await request('/api/profile','PUT',{ ...accountOptions, timeZone: 'Asia/Tokyo' })).status, 200);
  assert.equal((await (await request('/api/profile')).json()).profile.timeZone, 'Asia/Tokyo');
  await request('/api/profile','PUT', accountOptions);
  assert.equal((await (await request('/api/profile')).json()).profile.timeZone, 'Asia/Tokyo');
  await request('/api/profile','PUT',{ ...accountOptions, timeZone: null });
  assert.equal((await (await request('/api/profile')).json()).profile.timeZone, null);

  assert.equal((await request('/api/profile/notifications', 'PUT', { loginNotifications: false })).status, 200);
  assert.equal((await query('SELECT login_notifications FROM user_profiles WHERE user_id=1'))[0].login_notifications, 0);
  assert.equal((await request('/api/profile/notifications', 'PUT', { followerNotifications: 'false' })).status, 400);
  assert.equal((await request('/api/profile/notifications', 'PUT', { followerNotifications: false, feedReplyNotifications: false })).status, 200);
  const preferences = (await (await request('/api/profile')).json()).profile;
  assert.equal(preferences.followerNotifications, false);
  assert.equal(preferences.feedPostNotifications, true);
  assert.equal(preferences.feedReplyNotifications, false);
  assert.equal(preferences.loginNotifications, false);
  const invalidAvatar = new FormData();
  invalidAvatar.append('avatar', new Blob(['<script>not-an-image</script>'], { type: 'image/png' }), 'avatar.png');
  assert.equal((await fetch(origin + '/api/profile/avatar', { method: 'POST', headers: { Cookie: cookie }, body: invalidAvatar })).status, 400);
  const png = await require('sharp')({ create: { width: 3, height: 3, channels: 3, background: '#abcdef' } }).png().toBuffer();
  const validAvatar = new FormData();
  validAvatar.append('avatar', new Blob([png], { type: 'image/png' }), 'avatar.png');
  const avatar = await fetch(origin + '/api/profile/avatar', { method: 'POST', headers: { Cookie: cookie }, body: validAvatar });
  assert.equal(avatar.status, 200);
  const firstAvatar = (await avatar.json()).avatar;
  assert.equal(firstAvatar, '/media/avatar_1.png');
  assert.equal(fs.existsSync(path.join(mediaRoot, path.basename(firstAvatar))), true);
  const replacement = new FormData();
  replacement.append('avatar', new Blob([png], { type: 'image/png' }), 'avatar.png');
  const replaced = await fetch(origin + '/api/profile/avatar', { method: 'POST', headers: { Cookie: cookie }, body: replacement });
  assert.equal(replaced.status, 200);
  const currentAvatar = (await replaced.json()).avatar;
  assert.equal(currentAvatar, firstAvatar);
  assert.equal(fs.existsSync(path.join(mediaRoot, path.basename(firstAvatar))), true);
  assert.equal((await request('/api/profile/avatar', 'DELETE')).status, 200);
  assert.equal((await query('SELECT avatar FROM user_profiles WHERE user_id=1'))[0].avatar, '');
  assert.equal(fs.existsSync(path.join(mediaRoot, path.basename(currentAvatar))), false);
  const outsideFile = path.join(directory, 'sentinel.png');
  fs.writeFileSync(outsideFile, 'preserve');
  await query('UPDATE user_profiles SET avatar=? WHERE user_id=1', ['/media/../sentinel.png']);
  assert.equal((await request('/api/profile/avatar', 'DELETE')).status, 200);
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'preserve');
  assert.equal((await request('/api/profile', 'PUT', { username: '<script>', fullName: 'Alice', preferredLanguage: 'es' })).status, 400);
  assert.equal((await request('/api/profile/email', 'POST', { email: 'new@example.test', password: 'wrong' })).status, 403);
  const start = await (await request('/api/profile/connections/google/start', 'POST', { password: 'correct' })).json();
  const authorization = new URL(start.url); assert.equal(authorization.hostname, 'accounts.google.com'); assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  const failed = await request('/auth/oauth/google/finish?state=wrong&code=attacker'); assert.equal(failed.status, 303); assert.match(failed.headers.get('location'), /oauth-failed/);
  assert.equal(exchanges, 0);
  const linkStart = new URL((await (await request('/api/profile/connections/google/start', 'POST', { password: 'correct' })).json()).url);
  const callback = `/auth/oauth/google/finish?state=${linkStart.searchParams.get('state')}&code=valid-code`;
  assert.equal((await request(callback)).headers.get('location'), '/settings/connections');
  assert.equal((await query('SELECT user_id FROM oauth_identities'))[0].user_id, 1);
  assert.match((await request(callback)).headers.get('location'), /oauth-failed/);
  assert.equal(exchanges, 1);
  await request('/test/logout', 'POST'); cookie = '';
  const loginStart = new URL((await (await request('/api/auth/oauth/google/start', 'POST', { rememberMe: true })).json()).url);
  const loginResponse = await request(`/auth/oauth/google/finish?state=${loginStart.searchParams.get('state')}&code=login-code`);
  assert.equal(loginResponse.headers.get('location'), '/');
  assert.ok(Date.parse(loginResponse.headers.get('set-cookie').match(/Expires=([^;]+)/i)[1]) > Date.now() + 399 * 86400000);
  assert.deepEqual(await (await request('/test/state')).json(), {
    user: { id: 1, username: 'alice-new' }, pending: false, rememberMe: true,
  });
  await request('/test/logout', 'POST'); cookie = '';
  const shortLoginStart = new URL((await (await request('/api/auth/oauth/google/start', 'POST', {})).json()).url);
  const shortLoginResponse = await request(`/auth/oauth/google/finish?state=${shortLoginStart.searchParams.get('state')}&code=short-login-code`);
  assert.equal(shortLoginResponse.headers.get('location'), '/');
  assert.ok(Date.parse(shortLoginResponse.headers.get('set-cookie').match(/Expires=([^;]+)/i)[1]) < Date.now() + 31 * 60 * 1000);
  assert.equal((await (await request('/test/state')).json()).rememberMe, false);
  await query('UPDATE users SET two_factor_secret=? WHERE id=1', ['ciphertext']);
  await request('/test/logout', 'POST'); cookie = '';
  const secondFactorStart = new URL((await (await request('/api/auth/oauth/google/start', 'POST', { rememberMe: true })).json()).url);
  assert.equal((await request(`/auth/oauth/google/finish?state=${secondFactorStart.searchParams.get('state')}&code=2fa-code`)).headers.get('location'), '/two-factor');
  assert.deepEqual(await (await request('/test/state')).json(), { user: null, pending: true, rememberMe: true });
  await request('/test/logout', 'POST'); cookie = ''; subject = 'never-linked';
  const unlinkedStart = new URL((await (await request('/api/auth/oauth/google/start', 'POST', {})).json()).url);
  assert.match((await request(`/auth/oauth/google/finish?state=${unlinkedStart.searchParams.get('state')}&code=unlinked-code`)).headers.get('location'), /oauth-unlinked/);
  await request('/test/session/2', 'POST');
  assert.equal((await request('/api/admin/connections')).status, 403);
  assert.equal((await request('/api/profile/connections/google', 'DELETE', { password: 'wrong' })).status, 403);
  assert.equal((await request('/api/profile/email', 'POST', { email: 'new-bob@example.test', password: 'correct' })).status, 200);
  assert.equal(queuedMails.length, 2);
  assert.equal(queuedMails[0][1], 'Confirm your new email address');
  assert.equal(queuedMails[0][2].template, 'email_change_confirmation.html');
  assert.match(queuedMails[0][2].values.confirmation_link, /https:\/\/wiki\.test\/settings\/settings\?email-token=/);
  assert.equal(queuedMails[1][1], 'Email change requested');
  assert.equal(queuedMails[1][2].template, 'email_change_requested.html');
  assert.ok(queuedMails.every(([, , content]) => !content.html));
  const emailToken = lastToken;
  await query("INSERT INTO account_tokens (user_id,purpose) VALUES (2,'reset')");
  assert.equal((await query('SELECT email FROM users WHERE id=2'))[0].email, 'bob@example.test');
  assert.equal((await request('/api/profile/email/confirm', 'POST', { token: 'wrong-token' })).status, 400);
  assert.equal((await request('/api/profile/email/confirm', 'POST', { token: emailToken })).status, 200);
  assert.equal((await query('SELECT email FROM users WHERE id=2'))[0].email, 'new-bob@example.test');
  assert.ok((await query("SELECT used_at FROM account_tokens WHERE user_id=2 AND purpose='reset'"))[0].used_at);
  await request('/test/session/2', 'POST');
  assert.equal((await request('/api/profile/email/confirm', 'POST', { token: emailToken })).status, 400);
  revoked.add('account.connections');
  assert.equal((await request('/api/profile/connections/google/start', 'POST', { password: 'correct' })).status, 403);
  revoked.add('account.username');
  assert.equal((await request('/api/profile', 'PUT', { username: 'bob-new', fullName: '', preferredLanguage: 'en' })).status, 403);
  assert.equal((await request('/api/profile', 'PUT', { username: 'bob', fullName: 'Bob', preferredLanguage: 'es' })).status, 200);

  await request('/test/session/1', 'POST');
  const custom = {
    name: 'Example Identity', clientId: 'example-client', clientSecret: 'example-secret',
    authorize: 'https://login.example.test/authorize', token: 'https://login.example.test/token',
    user: 'https://login.example.test/me', scope: 'profile', subjectField: 'id', displayField: 'login',
    tokenAuth: 'client_secret_basic', create: true, icon: 'shield',
  };
  assert.equal((await request('/api/admin/connections/custom-arbitrary', 'PUT', custom)).status, 400);
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'PUT', { ...custom, icon: '', logo: 'https://other.test/logo.png' })).status, 400);
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'PUT', custom)).status, 200);
  const adminCatalog = await request('/api/admin/connections');
  assert.equal(adminCatalog.status, 200);
  assert.equal((await adminCatalog.json()).connections.find(row => row.provider === 'custom-example-ident').customConfig.name, custom.name);
  const catalog = await (await request('/api/auth/connections')).json();
  assert.deepEqual(catalog.connections.find(entry => entry.provider === 'custom-example-ident'), { provider: 'custom-example-ident', name: 'Example Identity', icon: 'shield' });
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'PUT', custom)).status, 409);
  revoked.delete('account.connections');
  const customStart = new URL((await (await request('/api/profile/connections/custom-example-ident/start', 'POST', { password: 'correct' })).json()).url);
  assert.equal(customStart.hostname, 'login.example.test');
  assert.equal(customStart.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(customStart.searchParams.get('redirect_uri'), 'https://wiki.test/auth/oauth/custom-example-ident/callback');
  subject = 'custom-alice';
  assert.equal((await request(`/auth/oauth/custom-example-ident/finish?state=${customStart.searchParams.get('state')}&code=valid-code`)).headers.get('location'), '/settings/connections');
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'PUT', { ...custom, create: false, subjectField: 'otherId' })).status, 409);
  const logo = '/media/providerlogo1234.png';
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'PUT', { ...custom, name: 'Renamed Identity', create: false, icon: '', logo })).status, 200);
  const updated = await (await request('/api/auth/connections')).json();
  assert.deepEqual(updated.connections.find(entry => entry.provider === 'custom-example-ident'), { provider: 'custom-example-ident', name: 'Renamed Identity', logo });
  await request('/test/logout', 'POST'); cookie = '';
  const customLogin = new URL((await (await request('/api/auth/oauth/custom-example-ident/start', 'POST', {})).json()).url);
  assert.equal((await request(`/auth/oauth/custom-example-ident/finish?state=${customLogin.searchParams.get('state')}&code=valid-code`)).headers.get('location'), '/two-factor');
  await request('/test/session/2', 'POST');
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'DELETE')).status, 403);
  await request('/test/session/1', 'POST');
  assert.equal((await request('/api/admin/connections/custom-example-ident', 'DELETE')).status, 200);
  assert.deepEqual(await query('SELECT provider FROM oauth_connections'), [{ provider: 'google' }]);
  assert.deepEqual(await query('SELECT provider FROM oauth_identities'), [{ provider: 'google' }]);
  assert.deepEqual(await query('SELECT setting_value FROM settings WHERE setting_key=?', ['oauth_custom-example-ident']), []);


});


test('profile schema upgrades a legacy profile and preserves inherited time zone', async () => {
  const pool = new SqlitePool(':memory:');
  try {
    await pool.query("CREATE TABLE user_profiles (user_id INTEGER PRIMARY KEY, full_name TEXT NOT NULL)");
    await pool.query("INSERT INTO user_profiles (user_id,full_name) VALUES (1,'Reader')");
    await ensureProfileSchema(pool);
    await ensureProfileSchema(pool);
    const [[account]] = await pool.query('SELECT full_name,time_zone FROM user_profiles WHERE user_id=1');
    assert.deepEqual(account, { full_name: 'Reader', time_zone: null });
  } finally {
    await pool.end();
  }
});
