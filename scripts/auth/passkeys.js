'use strict';

const crypto = require('node:crypto');
const { isIP } = require('node:net');
const webauthn = require('@simplewebauthn/server');
const { credentialBinding, persistAuthenticatedSession } = require('./session-security');
const { binding, sessionBinding } = require('./two-factor');
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const save = (session) =>
  new Promise((resolve, reject) => session.save((error) => (error ? reject(error) : resolve())));
const regenerate = (session) =>
  new Promise((resolve, reject) => session.regenerate((error) => (error ? reject(error) : resolve())));
const fail = (message = 'The passkey could not be verified. Try again.', status = 400) =>
  Object.assign(new Error(message), { status });
const statements = [
  `CREATE TABLE IF NOT EXISTS user_passkeys (id CHAR(64) NOT NULL PRIMARY KEY,user_id BIGINT NOT NULL,credential_id TEXT NOT NULL,public_key TEXT NOT NULL,counter BIGINT NOT NULL DEFAULT 0,user_handle VARCHAR(86) NOT NULL,transports TEXT NOT NULL,name VARCHAR(80) NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,last_used_at TIMESTAMP NULL)`,
  `CREATE TABLE IF NOT EXISTS passkey_challenges (id CHAR(64) NOT NULL PRIMARY KEY,session_hash CHAR(64) NOT NULL,purpose VARCHAR(20) NOT NULL,user_id BIGINT NULL,account_binding CHAR(64) NULL,challenge VARCHAR(128) NOT NULL,user_handle VARCHAR(86) NULL,expires_at BIGINT NOT NULL)`,
];
async function ensurePasskeySchema(pool) {
  for (const sql of statements) await pool.query(sql);
}
function relyingParty(configuredOrigin, req) {
  let value = configuredOrigin;
  if (!value && /^localhost(?::\d+)?$/.test(req.get('host') || '')) value = `http://${req.get('host')}`;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw fail('Configure BASE_URL with the HTTPS site address before using passkeys.', 503);
  }
  if (
    url.username ||
    url.password ||
    isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))
  )
    throw fail('Passkeys require HTTPS (or localhost for development).', 503);
  return { origin: url.origin, rpID: url.hostname };
}

const { requireAccountPermission } = require('../account-permissions');

function registerPasskeyRoutes(
  app,
  {
    pool,
    query,
    auth,
    canUser,
    limiter,
    authLimiter = limiter,
    bcrypt,
    sessionSecret,
    token,
    userView,
    invalidateUserSessions,
    notifySuccessfulLogin,
    notifySecurityChange = async () => false,
    verifyCaptcha,
    origin = () => process.env.BASE_URL,
    verification = webauthn,
  },
) {
  const wrap = (handler) => async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      await handler(req, res);
    } catch (error) {
      if (error.status) res.status(error.status).json({ error: error.message });
      else next(error);
    }
  };
  const currentUser = async (req) => {
    const [user] = await query('SELECT * FROM users WHERE id=?', [req.session.user.id]);
    if (!user?.verified_at || user.must_change_password)
      throw fail('Verify your account and complete any required password change first.', 403);
    return user;
  };
  const passwordCheck = async (req, user) => {
    const password = req.body?.password;
    if (
      typeof password !== 'string' ||
      !password ||
      Buffer.byteLength(password) > 72 ||
      !(await bcrypt.compare(password, user.password_hash))
    )
      throw fail('The current password is incorrect.', 403);
  };
  const ceremony = async (req, purpose, options, user, handle) => {
    const id = hash(crypto.randomBytes(32));
    await query('DELETE FROM passkey_challenges WHERE expires_at<=?', [Date.now()]);
    await query('DELETE FROM passkey_challenges WHERE session_hash=? AND purpose=?', [
      hash(req.sessionID),
      purpose,
    ]);
    await query(
      'INSERT INTO passkey_challenges (id,session_hash,purpose,user_id,account_binding,challenge,user_handle,expires_at) VALUES (?,?,?,?,?,?,?,?)',
      [
        id,
        hash(req.sessionID),
        purpose,
        user?.id || null,
        user ? binding(user) : null,
        options.challenge,
        handle || null,
        Date.now() + 300000,
      ],
    );
    req.session.passkeyChallenge = id;
    await save(req.session);
    return options;
  };
  const consume = async (req, purpose) => {
    const id = req.session.passkeyChallenge;
    delete req.session.passkeyChallenge;
    await save(req.session);
    if (typeof id !== 'string') throw fail();
    const [row] = await query(
      'SELECT * FROM passkey_challenges WHERE id=? AND session_hash=? AND purpose=? AND expires_at>?',
      [id, hash(req.sessionID), purpose, Date.now()],
    );
    if (!row) throw fail();
    const result = await query('DELETE FROM passkey_challenges WHERE id=?', [id]);
    if (result.affectedRows !== 1) throw fail();
    return row;
  };
  const response = (req) => {
    const value = req.body?.response;
    if (
      !value ||
      value.type !== 'public-key' ||
      typeof value.id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,2048}$/.test(value.id) ||
      JSON.stringify(value).length > 32768
    )
      throw fail();
    return value;
  };
  app.get(
    '/api/profile/passkeys',
    auth,
    wrap(async (req, res) => {
      const rows = await query(
        'SELECT id,name,created_at,last_used_at FROM user_passkeys WHERE user_id=? ORDER BY created_at,id',
        [req.session.user.id],
      );
      let available = true;
      try {
        relyingParty(origin(), req);
      } catch {
        available = false;
      }
      res.json({ passkeys: rows, available });
    }),
  );
  app.post(
    '/api/profile/passkeys/register/options',
    auth,
    limiter,
    wrap(async (req, res) => {
      await requireAccountPermission(canUser, req.session.user.id, 'passkeys');
      const user = await currentUser(req);
      await passwordCheck(req, user);
      const { rpID } = relyingParty(origin(), req);
      const keys = await query('SELECT credential_id,user_handle FROM user_passkeys WHERE user_id=?', [
        user.id,
      ]);
      if (keys.length >= 10) throw fail('You can register up to 10 passkeys.');
      const handle =
        keys[0]?.user_handle ||
        crypto.createHmac('sha256', sessionSecret).update(`passkey-user:${user.id}`).digest('base64url');
      const options = await verification.generateRegistrationOptions({
        rpName: 'TxWiki',
        rpID,
        userID: Buffer.from(handle, 'base64url'),
        userName: user.email,
        userDisplayName: user.username,
        attestationType: 'none',
        timeout: 300000,
        excludeCredentials: keys.map((key) => ({ id: key.credential_id })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      res.json(await ceremony(req, 'register', options, user, handle));
    }),
  );
  app.post(
    '/api/profile/passkeys/register/verify',
    auth,
    limiter,
    wrap(async (req, res) => {
      await requireAccountPermission(canUser, req.session.user.id, 'passkeys');
      const pending = await consume(req, 'register'),
        user = await currentUser(req);
      if (Number(pending.user_id) !== Number(user.id) || pending.account_binding !== binding(user))
        throw fail();
      const { origin: expectedOrigin, rpID } = relyingParty(origin(), req);
      const name = req.body?.name;
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\x00-\x1f]/.test(name))
        throw fail('Enter a passkey name of up to 80 characters.');
      let result;
      try {
        result = await verification.verifyRegistrationResponse({
          response: response(req),
          expectedChallenge: pending.challenge,
          expectedOrigin,
          expectedRPID: rpID,
          requireUserVerification: true,
        });
      } catch {
        throw fail();
      }
      if (!result.verified || !result.registrationInfo?.userVerified) throw fail();
      const credential = result.registrationInfo.credential;
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [users] = await conn.execute('SELECT * FROM users WHERE id=? FOR UPDATE', [user.id]);
        if (
          !users[0]?.verified_at ||
          users[0].must_change_password ||
          binding(users[0]) !== pending.account_binding
        )
          throw fail();
        const [keys] = await conn.execute('SELECT id FROM user_passkeys WHERE user_id=?', [user.id]);
        if (keys.length >= 10) throw fail('You can register up to 10 passkeys.');
        await conn.execute(
          'INSERT INTO user_passkeys (id,user_id,credential_id,public_key,counter,user_handle,transports,name) VALUES (?,?,?,?,?,?,?,?)',
          [
            hash(credential.id),
            user.id,
            credential.id,
            Buffer.from(credential.publicKey).toString('base64url'),
            credential.counter,
            pending.user_handle,
            JSON.stringify(credential.transports || []),
            name.trim(),
          ],
        );
        await conn.commit();
      } catch (error) {
        await conn.rollback();
        if (error.code === 'ER_DUP_ENTRY' || String(error.code).startsWith('SQLITE_CONSTRAINT'))
          throw fail('This passkey is already registered.');
        throw error;
      } finally {
        conn.release();
      }
      await notifySecurityChange(user, 'passkey_created.html', 'Passkey added', req, {
        passkey_name: name.trim(),
      });
      res.json({ ok: true });
    }),
  );
  app.delete(
    '/api/profile/passkeys/:id',
    auth,
    limiter,
    wrap(async (req, res) => {
      const user = await currentUser(req);
      await passwordCheck(req, user);
      if (!/^[a-f0-9]{64}$/.test(req.params.id)) throw fail();
      const [passkey] = await query('SELECT name FROM user_passkeys WHERE id=? AND user_id=?', [
        req.params.id,
        user.id,
      ]);
      if (!passkey) throw fail('Passkey not found.', 404);
      const result = await query('DELETE FROM user_passkeys WHERE id=? AND user_id=?', [
        req.params.id,
        user.id,
      ]);
      if (!result.affectedRows) throw fail('Passkey not found.', 404);
      await invalidateUserSessions(user.id, req.sessionID);
      if (req.session.passkeyId === req.params.id) delete req.session.passkeyId;
      await save(req.session);
      await notifySecurityChange(user, 'passkey_deleted.html', 'Passkey removed', req, {
        passkey_name: passkey.name,
      });
      res.json({ ok: true });
    }),
  );
  app.post(
    '/api/auth/passkeys/options',
    authLimiter,
    wrap(async (req, res) => {
      if (verifyCaptcha && !(await verifyCaptcha(req, 'login')))
        throw fail('Complete the CAPTCHA verification.');
      const { rpID } = relyingParty(origin(), req);
      const options = await verification.generateAuthenticationOptions({
        rpID,
        timeout: 300000,
        userVerification: 'required',
      });
      req.session.rememberMe = req.body?.rememberMe === true;
      res.json(await ceremony(req, 'authenticate', options));
    }),
  );
  app.post(
    '/api/auth/passkeys/verify',
    authLimiter,
    wrap(async (req, res) => {
      const pending = await consume(req, 'authenticate'),
        value = response(req);
      const { origin: expectedOrigin, rpID } = relyingParty(origin(), req);
      let user, key;
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [keys] = await conn.execute('SELECT * FROM user_passkeys WHERE id=? FOR UPDATE', [
          hash(value.id),
        ]);
        key = keys[0];
        if (!key || key.credential_id !== value.id || value.response?.userHandle !== key.user_handle)
          throw fail();
        const [users] = await conn.execute('SELECT * FROM users WHERE id=? FOR UPDATE', [key.user_id]);
        user = users[0];
        if (!user?.verified_at || user.must_change_password) throw fail();
        let result;
        try {
          result = await verification.verifyAuthenticationResponse({
            response: value,
            expectedChallenge: pending.challenge,
            expectedOrigin,
            expectedRPID: rpID,
            requireUserVerification: true,
            credential: {
              id: key.credential_id,
              publicKey: Buffer.from(key.public_key, 'base64url'),
              counter: Number(key.counter),
              transports: JSON.parse(key.transports),
            },
          });
        } catch {
          throw fail();
        }
        if (!result.verified || !result.authenticationInfo?.userVerified) throw fail();
        await conn.execute('UPDATE user_passkeys SET counter=?,last_used_at=CURRENT_TIMESTAMP WHERE id=?', [
          result.authenticationInfo.newCounter,
          key.id,
        ]);
        await conn.commit();
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
      const rememberMe = req.session.rememberMe === true;
      await regenerate(req.session);
      req.session.rememberMe = rememberMe;
      req.session.user = userView(user);
      req.session.credentialBinding = credentialBinding(user.id, user.password_hash);
      req.session.twoFactorBinding = sessionBinding(user.id, user.two_factor_secret);
      req.session.passkeyId = key.id;
      req.session.authenticatedAt = Date.now();
      req.session.csrfToken = token();
      persistAuthenticatedSession(req.session);
      await save(req.session);
      notifySuccessfulLogin(user, req);
      res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
    }),
  );
}
module.exports = { registerPasskeyRoutes, ensurePasskeySchema, statements, relyingParty };
