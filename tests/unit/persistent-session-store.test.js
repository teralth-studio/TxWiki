'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { SqlitePool } = require('../../scripts/database');
const SqliteSessionStore = require('../../scripts/sqlite-session-store');
const MySQLSessionStore = require('../../scripts/mysql-session-store');
const { ANONYMOUS_SESSION_MS, PERSISTENT_COOKIE_MS } = require('../../scripts/session-security');
const call = (store, method, ...args) => new Promise((resolve, reject) => store[method](...args, (error, result) => error ? reject(error) : resolve(result)));

test('SQLite applies idle expiry to ordinary sessions and preserves explicitly remembered sessions', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-persistent-'));
  const file = path.join(root, 'sessions.sqlite');
  let pool = new SqlitePool(file), store = new SqliteSessionStore(pool);
  const now = Date.now();
  const shortSession = {
    user: { id: 1 },
    rememberMe: false,
    cookie: { originalMaxAge: ANONYMOUS_SESSION_MS, expires: new Date(now + ANONYMOUS_SESSION_MS).toISOString() },
  };
  const rememberedSession = {
    user: { id: 2 },
    rememberMe: true,
    cookie: { originalMaxAge: PERSISTENT_COOKIE_MS, expires: new Date(now + PERSISTENT_COOKIE_MS).toISOString() },
  };
  const expiredSession = {
    user: { id: 3 },
    rememberMe: false,
    cookie: { originalMaxAge: ANONYMOUS_SESSION_MS, expires: new Date(now - 1).toISOString() },
  };
  const legacySession = {
    user: { id: 4 },
    cookie: { originalMaxAge: PERSISTENT_COOKIE_MS, expires: new Date(now - ANONYMOUS_SESSION_MS - 1 + PERSISTENT_COOKIE_MS).toISOString() },
  };
  try {
    await store.onReady();
    await call(store, 'set', 'short', shortSession);
    await call(store, 'set', 'remembered', rememberedSession);
    await call(store, 'set', 'expired', expiredSession);
    await pool.execute(
      'INSERT INTO sessions (sid,expires,data) VALUES (?,?,?)',
      ['legacy', null, JSON.stringify(legacySession)],
    );
    assert.equal((await call(store, 'get', 'short')).user.id, 1);
    assert.equal((await call(store, 'get', 'remembered')).user.id, 2);
    assert.equal(await call(store, 'get', 'expired'), null);
    assert.equal(await call(store, 'get', 'legacy'), null);
    store.close(); await pool.end();
    pool = new SqlitePool(file); store = new SqliteSessionStore(pool); await store.onReady();
    assert.equal((await call(store, 'get', 'remembered')).user.id, 2);
    await call(store, 'touch', 'short', shortSession);
    const [rows] = await pool.execute('SELECT expires FROM sessions WHERE sid=?', ['short']);
    assert.ok(Math.abs(rows[0].expires - Date.parse(shortSession.cookie.expires)) < 1000);
    assert.equal(await call(store, 'length'), 2);
    await call(store, 'destroy', 'remembered');
    assert.equal(await call(store, 'get', 'remembered'), null);
  } finally { store.close(); await pool.end(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('MySQL expires ordinary and legacy sessions while keeping remembered sessions until cookie expiry', async () => {
  const queries = [], records = new Map();
  const connection = { query(sql, params) {
    queries.push({ sql, params });
    if (sql.startsWith('INSERT')) records.set(params[0], { expires: params[1], data: params[2] });
    else if (sql.startsWith('SELECT data,expires')) return Promise.resolve([[records.get(params[0])].filter(Boolean)]);
    else if (sql.startsWith('UPDATE sessions')) { if (records.has(params[1])) records.get(params[1]).expires = params[0]; }
    else if (sql.startsWith('DELETE FROM sessions WHERE session_id=?')) records.delete(params[0]);
    else if (sql.startsWith('DELETE FROM sessions')) {
      for (const [id, row] of records) if (row.expires !== 0 && row.expires < params[0]) records.delete(id);
    } else if (sql.startsWith('DELETE FROM ??')) records.delete(params.at(-1));
    else if (sql.startsWith('SELECT COUNT')) return Promise.resolve([[{ count: records.size }]]);
    else if (sql.startsWith('SELECT data FROM')) return Promise.resolve([[...records.values()]]);
    return Promise.resolve([[]]);
  } };
  const store = new MySQLSessionStore({ createDatabaseTable: false, clearExpired: false }, connection);
  try {
    await store.onReady();
    const now = Date.now();
    const shortSession = {
      user: { id: 1 },
      rememberMe: false,
      cookie: { originalMaxAge: ANONYMOUS_SESSION_MS, expires: new Date(now + ANONYMOUS_SESSION_MS).toISOString() },
    };
    const rememberedSession = {
      user: { id: 2 },
      rememberMe: true,
      cookie: { originalMaxAge: PERSISTENT_COOKIE_MS, expires: new Date(now + PERSISTENT_COOKIE_MS).toISOString() },
    };
    const expiredSession = {
      user: { id: 3 },
      rememberMe: false,
      cookie: { originalMaxAge: ANONYMOUS_SESSION_MS, expires: new Date(now - 1).toISOString() },
    };
    const legacySession = {
      user: { id: 4 },
      cookie: { originalMaxAge: PERSISTENT_COOKIE_MS, expires: new Date(now - ANONYMOUS_SESSION_MS - 1 + PERSISTENT_COOKIE_MS).toISOString() },
    };
    await call(store, 'set', 'short', shortSession);
    await call(store, 'set', 'remembered', rememberedSession);
    await call(store, 'set', 'expired', expiredSession);
    records.set('legacy', { expires: 0, data: JSON.stringify(legacySession) });
    assert.ok(records.get('short').expires > 0);
    assert.ok(records.get('remembered').expires > records.get('short').expires);
    assert.equal(await call(store, 'get', 'expired'), null);
    assert.equal(await call(store, 'get', 'legacy'), null);
    await store.clearExpiredSessions();
    assert.equal(records.has('expired'), false);
    assert.equal((await call(store, 'get', 'short')).user.id, 1);
    assert.equal((await call(store, 'get', 'remembered')).user.id, 2);
    await call(store, 'touch', 'short', shortSession);
    assert.ok(Math.abs(records.get('short').expires - Date.parse(shortSession.cookie.expires) / 1000) < 1);
    assert.equal(await call(store, 'length'), 2);
    assert.deepEqual((await call(store, 'all')).map(value => value.user.id).sort(), [1, 2]);
    await call(store, 'destroy', 'remembered'); assert.equal(await call(store, 'get', 'remembered'), null);
    await call(store, 'touch', 'remembered', rememberedSession);
    assert.equal(await call(store, 'get', 'remembered'), null);
    assert.ok(queries.some(query => query.sql.includes('expires<>0')));
  } finally { await store.close(); }
});
