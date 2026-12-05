const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startPasskeyServer } = require('../helpers/passkey-server.cjs');
const { relyingParty, ensurePasskeySchema } = require('../../scripts/auth/passkeys');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

test('passkeys require a configured HTTPS relying party and ignore attacker supplied hosts', () => {
  assert.throws(() => relyingParty(undefined, { get: () => 'attacker.test' }));
  assert.throws(() => relyingParty('http://wiki.test', { get: () => 'wiki.test' }));
  assert.deepEqual(relyingParty('https://wiki.test/base', { get: () => 'attacker.test' }), { origin: 'https://wiki.test', rpID: 'wiki.test' });
});

test('a session authenticated with a deleted passkey is rejected on its next API request', async () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const { credentialBinding } = require('../../scripts/session-security');
  const { sessionBinding } = require('../../scripts/two-factor');
  const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf("app.use('/api', async (req, res, next) => {");
  const end = source.indexOf('\nconst mustRotate', start);
  assert.ok(start > 0 && end > start);
  let middleware, exists = true, revoked = false;
  const user = { password_hash: 'stored-password-hash', two_factor_secret: 'encrypted-totp' };
  vm.runInNewContext(source.slice(start, end), { app: { use: (path, handler) => { middleware = handler; } }, credentialBinding, twoFactorSessionBinding: sessionBinding, query: async sql => sql.includes('user_passkeys') ? exists ? [{ id: 'key' }] : [] : [user] });
  const req = { originalUrl: '/api/profile', session: { user: { id: 1 }, credentialBinding: credentialBinding(1, user.password_hash), twoFactorBinding: sessionBinding(1, user.two_factor_secret), passkeyId: 'key', regenerate: callback => { revoked = true; callback(); } } };
  let passed = false, status;
  const res = { status: value => { status = value; return res; }, json() {} };
  await middleware(req, res, error => { if (error) throw error; passed = true; });
  assert.equal(passed, true); assert.equal(revoked, false);
  exists = false; passed = false;
  await middleware(req, res, error => { if (error) throw error; passed = true; });
  assert.equal(passed, false); assert.equal(revoked, true); assert.equal(status, 401);
});

test('passkey ceremonies enforce reauthentication, ownership, UV, binding, one use and preserve password/OAuth 2FA', async t => {
  let verified = true, userVerified = true;
  let userLimiterCalls = 0, authLimiterCalls = 0;
  const verification = {
    ...require('@simplewebauthn/server'),
    verifyRegistrationResponse: async options => {
      assert.equal(options.requireUserVerification, true);
      return { verified, registrationInfo: { userVerified, credential: { id: 'dGVzdC1jcmVkZW50aWFs', publicKey: Buffer.from('test-public-key'), counter: 0, transports: ['internal'] } } };
    },
    verifyAuthenticationResponse: async options => {
      assert.equal(options.requireUserVerification, true);
      return { verified, authenticationInfo: { userVerified, newCounter: 1 } };
    },
  };
  const fixture = await startPasskeyServer(verification, undefined, {
    limiter: (req, res, next) => {
      userLimiterCalls++;
      try {
        `user:${req.session.pendingTwoFactor?.id || req.session.user.id}`;
        next();
      } catch (error) {
        next(error);
      }
    },
    authLimiter: (req, res, next) => {
      authLimiterCalls++;
      next();
    },
  }); t.after(fixture.close);
  let cookie = '', csrf = '';
  const request = async (url, method = 'GET', body, headers = {}) => {
    const result = await fetch(fixture.origin + url, { method, redirect: 'manual', headers: { cookie, origin: fixture.origin, 'x-csrf-token': csrf, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (result.headers.get('set-cookie')) cookie = result.headers.get('set-cookie').split(';')[0];
    return result;
  };
  const refresh = async () => { csrf = (await (await request('/api/auth/me')).json()).csrfToken; };
  await refresh();
  assert.equal((await request('/api/profile/passkeys')).status, 401);
  assert.equal((await request('/api/auth/passkeys/options', 'POST', {}, { 'x-csrf-token': '' })).status, 403);
  assert.equal((await request('/api/auth/passkeys/options', 'POST', {}, { origin: 'https://evil.test' })).status, 403);
  await request('/fixture/session/1', 'POST'); await refresh();
  assert.equal((await request('/api/profile/passkeys/register/options', 'POST', { password: 'wrong' })).status, 403);
  const registration = async () => (await request('/api/profile/passkeys/register/options', 'POST', { password: fixture.password })).json();
  let options = await registration();
  assert.equal(options.authenticatorSelection.userVerification, 'required');
  assert.equal(options.authenticatorSelection.residentKey, 'required');
  const response = { type: 'public-key', id: 'dGVzdC1jcmVkZW50aWFs', response: {} };
  const register = () => request('/api/profile/passkeys/register/verify', 'POST', { name: '<img src=x onerror=alert(1)>', response });
  await fixture.query('UPDATE passkey_challenges SET expires_at=0');
  assert.equal((await register()).status, 400);
  await registration(); userVerified = false;
  assert.equal((await register()).status, 400);
  assert.equal((await register()).status, 400);
  await registration(); userVerified = true;
  await fixture.query('UPDATE users SET password_hash=? WHERE id=1', ['changed']);
  assert.equal((await register()).status, 400);
  const bcrypt = require('bcryptjs'); await fixture.query('UPDATE users SET password_hash=? WHERE id=1', [await bcrypt.hash(fixture.password, 4)]);
  await registration();
  assert.equal((await register()).status, 200);
  assert.equal(fixture.securityNotifications.length, 1);
  assert.equal(fixture.securityNotifications[0][1], 'passkey_created.html');
  assert.equal(fixture.securityNotifications[0][2], 'Passkey added');
  assert.equal(fixture.securityNotifications[0][4].passkey_name, '<img src=x onerror=alert(1)>');
  assert.equal((await register()).status, 400);
  await registration(); assert.equal((await register()).status, 400);
  await ensurePasskeySchema(fixture.pool);
  const listed = await (await request('/api/profile/passkeys')).json();
  assert.equal(listed.passkeys.length, 1);
  assert.equal(listed.passkeys[0].public_key, undefined);
  const [key] = await fixture.query('SELECT * FROM user_passkeys');
  assert.equal((await fixture.query('SELECT two_factor_secret FROM users WHERE id=1'))[0].two_factor_secret, 'encrypted-test-totp');
  await request('/fixture/session/2', 'POST'); await refresh();
  assert.equal((await (await request('/api/profile/passkeys')).json()).passkeys.length, 0);
  assert.equal((await request('/api/profile/passkeys/' + key.id, 'DELETE', { password: fixture.password })).status, 404);
  await request('/fixture/session/1', 'POST'); await refresh();
  assert.equal((await request('/api/admin/connections/google', 'PUT', { clientId: 'test-id', clientSecret: 'test-secret', redirectUri: fixture.origin + '/auth/oauth/google/callback' })).status, 200);
  await fixture.query('INSERT INTO oauth_identities (provider,subject,user_id,display_name) VALUES (?,?,?,?)', ['google', 'fixture-linked', 1, 'Fixture']);
  await request('/fixture/logout', 'POST'); cookie = ''; await refresh();
  const oauth = await (await request('/api/auth/oauth/google/start', 'POST', {})).json();
  const stateValue = new URL(oauth.url).searchParams.get('state');
  const callback = await request('/auth/oauth/google/finish?code=fixture&state=' + stateValue);
  assert.equal(callback.headers.get('location'), '/two-factor');
  const oauthState = await (await request('/fixture/state')).json();
  assert.equal(oauthState.user, null); assert.equal(oauthState.pendingTwoFactor, true);
  await request('/fixture/logout', 'POST'); cookie = ''; await refresh();
  const login = await request('/api/auth/login', 'POST', { email: 'user1@example.test', password: fixture.password });
  assert.equal((await login.json()).pendingTwoFactor, true);
  assert.equal((await (await request('/fixture/state')).json()).user, null);
  await request('/fixture/logout', 'POST'); cookie = ''; await refresh();
  const authentication = () => request('/api/auth/passkeys/options', 'POST', { rememberMe: true });
  const userLimiterCallsBeforeLogin = userLimiterCalls;
  assert.equal((await authentication()).status, 200);
  assert.equal(authLimiterCalls, 1);
  assert.equal(userLimiterCalls, userLimiterCallsBeforeLogin);
  const assertion = { type: 'public-key', id: key.credential_id, response: { userHandle: 'wrong' } };
  const authenticate = () => request('/api/auth/passkeys/verify', 'POST', { response: assertion });
  assert.equal((await authenticate()).status, 400);
  assert.equal(authLimiterCalls, 2);
  assertion.response.userHandle = key.user_handle;
  await authentication(); userVerified = false; assert.equal((await authenticate()).status, 400);
  await authentication(); userVerified = true; verified = false; assert.equal((await authenticate()).status, 400);
  await authentication(); verified = true;
  const before = (await (await request('/fixture/state')).json()).sessionID;
  const success = await authenticate(); assert.equal(success.status, 200);
  assert.equal((await success.json()).user.twoFactorEnabled, true);
  const state = await (await request('/fixture/state')).json();
  assert.equal(state.pendingTwoFactor, false); assert.notEqual(state.sessionID, before);
  assert.equal(state.passkeyId, hash(key.credential_id)); assert.ok(state.credentialBinding && state.twoFactorBinding);
  await refresh();
  assert.equal((await authenticate()).status, 400);
  await request('/fixture/session/1', 'POST'); await refresh();
  assert.equal((await request('/api/profile/passkeys/' + key.id, 'DELETE', { password: 'wrong' })).status, 403);
  assert.equal((await request('/api/profile/passkeys/' + key.id, 'DELETE', { password: fixture.password })).status, 200);
  assert.equal(fixture.securityNotifications.length, 2);
  assert.equal(fixture.securityNotifications[1][1], 'passkey_deleted.html');
  assert.equal(fixture.securityNotifications[1][2], 'Passkey removed');
  assert.equal(fixture.securityNotifications[1][4].passkey_name, '<img src=x onerror=alert(1)>');
  await request('/fixture/logout', 'POST'); cookie = ''; await refresh(); await authentication();
  assert.equal((await authenticate()).status, 400);
});
