const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const session = require('express-session');
const {
  ANONYMOUS_SESSION_MS,
  PERSISTENT_COOKIE_MS,
  persistAuthenticatedSession,
  refreshAuthenticatedSession,
} = require('../../scripts/session-security');
const { createSiteRateLimiter } = require('../../scripts/site-rate-limit');

async function listen(app) {
  return new Promise(resolve => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  server.closeAllConnections();
  return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

test('authenticated sessions persist beyond old idle and absolute limits, renew cookies and revoke on logout', async () => {
  const app = express(), store = new session.MemoryStore();
  app.use(session({ name: 'teralth.sid', secret: 'integration-test-secret-not-used-in-production', store,
    resave: false, saveUninitialized: false, rolling: true,
    cookie: { httpOnly: true, sameSite: 'strict', maxAge: ANONYMOUS_SESSION_MS } }));
  app.use(refreshAuthenticatedSession);
  app.post('/login', (req, res) => {
    req.session.regenerate(error => {
      if (error) return res.sendStatus(500);
      req.session.user = { id: 1 };
      persistAuthenticatedSession(req.session);
      res.json({ id: req.sessionID });
    });
  });
  app.get('/private', (req, res) => res.sendStatus(req.session?.user ? 204 : 401));
  app.post('/logout', (req, res) => req.session.destroy(error => error ? res.sendStatus(500) : res.clearCookie('teralth.sid').sendStatus(204)));
  const server = await listen(app), url = `http://127.0.0.1:${server.address().port}`;
  try {
    const login = await fetch(url + '/login', { method: 'POST' }), id = (await login.json()).id;
    const header = login.headers.get('set-cookie'), cookie = header.split(';')[0];
    assert.match(header, /HttpOnly/i); assert.match(header, /SameSite=Strict/i);
    assert.ok(Date.parse(header.match(/Expires=([^;]+)/i)[1]) > Date.now() + 399 * 86400000);
    const stored = JSON.parse(store.sessions[id]);
    assert.ok(Math.abs(stored.cookie.originalMaxAge - PERSISTENT_COOKIE_MS) < 10);
    stored.authenticatedAt = Date.now() - 60 * 86400000;
    // A still-valid legacy cookie is upgraded instead of logging the user out.
    stored.cookie.originalMaxAge = ANONYMOUS_SESSION_MS;
    stored.cookie.expires = new Date(Date.now() + ANONYMOUS_SESSION_MS).toISOString();
    store.sessions[id] = JSON.stringify(stored);
    const response = await fetch(url + '/private', { headers: { cookie } });
    assert.equal(response.status, 204);
    assert.ok(Date.parse(response.headers.get('set-cookie').match(/Expires=([^;]+)/i)[1]) > Date.now() + 399 * 86400000);
    assert.equal((await fetch(url + '/private')).status, 401);
    assert.equal((await fetch(url + '/logout', { method: 'POST', headers: { cookie } })).status, 204);
    assert.equal(store.sessions[id], undefined);
    assert.equal((await fetch(url + '/private', { headers: { cookie } })).status, 401);
  } finally { await close(server); }
});

test('anonymous and pending authentication keep their short lifetime', () => {
  for (const extra of [{}, { pendingTwoFactor: { id: 1 } }, { pendingVerification: { id: 1 } }]) {
    const data = { cookie: new session.Cookie({ maxAge: ANONYMOUS_SESSION_MS }), ...extra };
    persistAuthenticatedSession(data);
    assert.ok(Math.abs(data.cookie.originalMaxAge - ANONYMOUS_SESSION_MS) < 10);
  }
});

test('site rate limiter enforces request limits per client IP', async () => {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(createSiteRateLimiter(2));
  app.get('/', (req, res) => res.sendStatus(204));
  const server = await listen(app);
  const url = `http://127.0.0.1:${server.address().port}/`;
  try {
    const request = ip => fetch(url, { headers: { 'x-forwarded-for': ip } });
    assert.equal((await request('192.0.2.1')).status, 204);
    assert.equal((await request('192.0.2.1')).status, 204);
    const rejected = await request('192.0.2.1');
    assert.equal(rejected.status, 429);
    assert.ok(rejected.headers.get('retry-after'));
    assert.equal((await request('192.0.2.2')).status, 204);
  } finally {
    await close(server);
  }
});
