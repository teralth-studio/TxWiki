'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { registerSiteAccess } = require('../../scripts/site/site-access');

function fixture() {
  let stored = { mode: 'public' };
  const middleware = [], handlers = new Map();
  const bind = method => (path, ...route) => handlers.set(method + path, route.at(-1));
  registerSiteAccess({
    get: bind('GET'), post: bind('POST'), put: bind('PUT'), use: handler => middleware.push(handler),
  }, {
    query: async (sql, args) => {
      if (sql.startsWith('SELECT')) return [{ setting_value: stored }];
      stored = JSON.parse(args[0]);
    },
    json: value => value,
    bcrypt,
    token: (() => { let revision = 0; return () => String(++revision); })(),
    auth() {}, limiter() {}, requirePermission() {},
    canUser: async (id, permission) => id === 1 && permission === 'site.view_private',
    wikiDocument: () => '<html lang="en"><body></body></html>',
  });
  async function call(path, { method = 'GET', session = {}, body = {}, route = false } = {}) {
    const req = { path, method, session, body, accepts: () => true, get: () => undefined };
    const result = { status: 200, headers: {} };
    const response = {
      set(values) { Object.assign(result.headers, values); return this; },
      status(status) { result.status = status; return this; },
      sendStatus(status) { result.status = status; return this; },
      type(value) { result.type = value; return this; },
      send(value) { result.payload = value; return this; },
      json(value) { result.payload = value; return this; },
    };
    session.save = callback => callback();
    const handler = route ? handlers.get(method + path) : middleware[0];
    await handler(req, response, error => {
      if (error) throw error;
      result.allowed = true;
    });
    return result;
  }
  return { call, configure: (body) => call('/api/admin/site-access', { method: 'PUT', route: true, body }) };
}

test('site visibility applies to pages, profiles, publications and their assets', async () => {
  const { call, configure } = fixture();
  const protectedPaths = ['/guide', '/profile/example', '/api/profiles/1/posts', '/api/search', '/media/image.webp', '/attachments/1'];
  assert.equal((await call('/guide')).allowed, true);
  await configure({ mode: 'account' });
  for (const path of protectedPaths) {
    const denied = await call(path);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers['Cache-Control'], 'private, no-store');
    assert.equal((await call(path, { session: { user: { id: 2 } } })).allowed, true);
  }
  assert.equal((await call('/api/auth/login')).allowed, true);
  assert.equal((await call('/sitemap.xml')).status, 404);
  assert.match((await call('/robots.txt')).payload, /Disallow: \//);

  await configure({ mode: 'private' });
  assert.equal((await call('/guide', { session: { user: { id: 2 } } })).status, 403);
  assert.equal((await call('/guide', { session: { user: { id: 1 }, pendingTwoFactor: true } })).status, 403);
  assert.equal((await call('/guide', { session: { user: { id: 1 } } })).allowed, true);
});

test('changing the site password invalidates previously unlocked sessions', async () => {
  const { call, configure } = fixture();
  await configure({ mode: 'password', password: 'initial-password' });
  const session = {};
  const unlock = password => call('/api/site-access', { method: 'POST', session, route: true, body: { password } });
  assert.equal((await unlock('wrong-password')).status, 403);
  assert.equal((await unlock('initial-password')).status, 200);
  assert.equal((await call('/guide', { session })).allowed, true);
  await configure({ mode: 'password', password: 'replacement-password' });
  assert.equal((await call('/guide', { session })).status, 403);
  assert.equal((await unlock('initial-password')).status, 403);
  assert.equal((await unlock('replacement-password')).status, 200);
  assert.equal((await call('/guide', { session })).allowed, true);
});
