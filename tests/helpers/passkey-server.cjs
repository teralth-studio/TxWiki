const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { SqlitePool } = require('../../scripts/database');
const { registerPasskeyRoutes, ensurePasskeySchema } = require('../../scripts/auth/passkeys');
const { registerProfileRoutes } = require('../../scripts/profile-routes');
const { ensureProfileSchema } = require('../../scripts/profile-schema');
const { credentialBinding, persistAuthenticatedSession } = require('../../scripts/session-security');
const { binding, sessionBinding, LIFETIME } = require('../../scripts/two-factor');
const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../../scripts/public-scripts');

async function startPasskeyServer(verification, registerExtra, limiters = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-passkeys-'));
  const pool = new SqlitePool(path.join(directory, 'test.sqlite'));
  const query = async (sql, args = []) => (await pool.execute(sql, args))[0];
  for (const sql of fs.readFileSync('databases/schemas/schema.sqlite.sql', 'utf8').split(';').map(s => s.trim()).filter(Boolean)) await pool.query(sql);
  await ensureProfileSchema(pool); await ensurePasskeySchema(pool);
  const password = crypto.randomBytes(24).toString('base64url'), passwordHash = await bcrypt.hash(password, 4);
  const usernames = Object.fromEntries([1, 2].map(id => [id, `fixture${id}${crypto.randomBytes(4).toString('hex')}`]));
  for (const id of [1, 2]) await query('INSERT INTO users (id,email,username,password_hash,verified_at,two_factor_secret) VALUES (?,?,?,?,CURRENT_TIMESTAMP,?)', [id, `user${id}@example.test`, usernames[id], passwordHash, 'encrypted-test-totp']);
  const securityNotifications = [];
  const app = express(); app.use(express.json({ limit: '64kb' }));
  app.use(session({ // njsscan-ignore: cookie_session_no_domain, cookie_session_no_secure
    name: 'teralth.sid',
    secret: crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      maxAge: 60 * 60 * 1000,
      path: '/'
    }
  }));
  const token = () => crypto.randomBytes(32).toString('hex');
  const userView = user => ({ id: user.id, username: user.username, email: user.email, role: 'user', twoFactorEnabled: !!user.two_factor_secret });
  const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n');
  const csrfStart = source.indexOf("app.use('/api', (req, res, next) => {\n  if (['POST', 'PUT', 'PATCH', 'DELETE']");
  const csrfEnd = source.indexOf('\nconst imageUploadLimitValue', csrfStart);
  vm.runInNewContext(source.slice(csrfStart, csrfEnd), { app, URL });
  app.post('/fixture/session/:id', async (req, res) => { const [user] = await query('SELECT * FROM users WHERE id=?', [req.params.id]); req.session.user = userView(user); req.session.csrfToken = token(); res.json({ csrfToken: req.session.csrfToken }); });
  app.get('/fixture/state', (req, res) => res.json({ user: req.session.user || null, pendingTwoFactor: !!req.session.pendingTwoFactor, credentialBinding: req.session.credentialBinding, twoFactorBinding: req.session.twoFactorBinding, passkeyId: req.session.passkeyId, sessionID: req.sessionID }));
  app.post('/fixture/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
  app.get('/api/auth/me', async (req, res) => {
    req.session.csrfToken ||= token();
    const user = req.session.user;
    const [preferences] = user ? await query('SELECT full_name, avatar, time_zone FROM user_profiles WHERE user_id=?', [user.id]) : [];
    res.json({ user: user ? { ...user, fullName: preferences?.full_name ?? '', avatar: preferences?.avatar ?? null, timeZone: preferences?.time_zone ?? null } : null, csrfToken: req.session.csrfToken });
  });
  const noop = (req, res, next) => next();
  const auth = (req, res, next) => req.session.user ? next() : res.sendStatus(401);
  const deps = { canUser: async () => true, pool, query, auth, limiter: noop, bcrypt, uploadsRoot: path.join(directory, 'uploads'), sessionSecret: 'fixture secret for passkey handles', token, userView, invalidateUserSessions: async () => {}, notifySuccessfulLogin: () => {}, notifySecurityChange: async (...args) => { securityNotifications.push(args); }, origin: () => origin, ...(verification ? { verification } : {}) };
  registerPasskeyRoutes(app, { ...deps, limiter: limiters.limiter || noop, authLimiter: limiters.authLimiter || noop });
  registerExtra?.(app,deps);
  const accountRoutes = fs.readFileSync('scripts/auth/account-routes.js', 'utf8');
  const loginStart = accountRoutes.indexOf("app.post('/api/auth/login',");
  const loginEnd = accountRoutes.indexOf("app.post('/api/auth/logout',", loginStart);
  vm.runInNewContext(accountRoutes.slice(loginStart, loginEnd), { app, loginLimiter: noop, loginAccountLimiter: noop, verifyCaptcha: async () => true, query, bcrypt, DUMMY_HASH: passwordHash, restoreExpiredTemporaryPassword: async () => {}, token, userView, credentialBinding, persistAuthenticatedSession, twoFactorBinding: binding, TWO_FACTOR_LIFETIME: LIFETIME, notifySuccessfulLogin: () => {}, Buffer });
  registerProfileRoutes(app, { ...deps, requirePermission: () => noop, baseUrl: () => origin, publicUserView: async user => userView(user), enqueueMail: async () => {}, emailTemplate: () => ({ text: '' }), mediaRoot: directory, verifyCaptcha: async () => true, activeLanguages: async () => ['en', 'es'], resolveIdentity: async () => ({ subject: 'fixture-linked', displayName: 'Fixture' }) });
  app.get('/api/config', (_req, res) => res.json({ site: { name: 'Wiki', timeZone: 'UTC' }, spaces: [{ slug: 'main', name: 'Docs' }], languages: ['en', 'es'], captcha: { enabled: false } }));
  app.get('/api/pages', (_req, res) => res.json({ pages: [], categories: [] }));
  app.get('/api/admin/permissions', (_req, res) => res.json({ permissions: [] }));
  app.use(publicScripts); app.use(publicStaticOnly);
  app.get('/{*path}', sendPublicHtml('index.html'));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  const origin = `http://localhost:${server.address().port}`;
  return { origin, pool, query, password, usernames, securityNotifications, close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await pool.end(); fs.rmSync(directory, { recursive: true, force: true }); } };
}
module.exports = { startPasskeyServer };
