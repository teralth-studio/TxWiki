'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { SqlitePool } = require('../../scripts/database');
const SqliteSessionStore = require('../../scripts/sqlite-session-store');
const MySQLSessionStore = require('../../scripts/mysql-session-store');
const call = (store, method, ...args) => new Promise((resolve, reject) => store[method](...args, (error, result) => error ? reject(error) : resolve(result)));

test('SQLite authenticated sessions survive expiry cleanup, store restart and touch, while logout deletes them', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-persistent-'));
  const file = path.join(root, 'sessions.sqlite');
  let pool = new SqlitePool(file), store = new SqliteSessionStore(pool);
  const data = { user: { id: 1 }, cookie: { expires: new Date(Date.now() - 86400000).toISOString() } };
  try {
    await store.onReady();
    await call(store, 'set', 'signed', data);
    await call(store, 'set', 'expired-anonymous', { cookie: data.cookie });
    await pool.execute('DELETE FROM sessions WHERE expires IS NOT NULL AND expires<=?', [Date.now()]);
    assert.equal((await call(store, 'get', 'signed')).user.id, 1);
    assert.equal(await call(store, 'get', 'expired-anonymous'), null);
    store.close(); await pool.end();
    pool = new SqlitePool(file); store = new SqliteSessionStore(pool); await store.onReady();
    assert.equal((await call(store, 'get', 'signed')).user.id, 1);
    await call(store, 'touch', 'signed', data);
    const [rows] = await pool.execute('SELECT expires FROM sessions WHERE sid=?', ['signed']);
    assert.equal(rows[0].expires, null);
    assert.equal(await call(store, 'length'), 1);
    await call(store, 'destroy', 'signed');
    assert.equal(await call(store, 'get', 'signed'), null);
  } finally { store.close(); await pool.end(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('MySQL uses non-expiring records without changing its existing schema or skipping anonymous cleanup', async () => {
  const queries = [], records = new Map();
  const connection = { query(sql, params) {
    queries.push({ sql, params });
    if (sql.startsWith('INSERT')) records.set(params[0], { expires: params[1], data: params[2] });
    else if (sql.startsWith('SELECT data,expires')) return Promise.resolve([[records.get(params[0])].filter(Boolean)]);
    else if (sql.startsWith('UPDATE sessions')) { if (records.has(params[1])) records.get(params[1]).expires = params[0]; }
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
    const data = { user: { id: 1 }, cookie: { expires: new Date(Date.now() - 86400000).toISOString() } };
    await call(store, 'set', 'signed', data);
    await call(store, 'set', 'anonymous', { cookie: data.cookie });
    assert.equal(records.get('signed').expires, 0);
    assert.equal(await call(store, 'get', 'anonymous'), null);
    await store.clearExpiredSessions();
    assert.equal(records.has('anonymous'), false);
    assert.equal((await call(store, 'get', 'signed')).user.id, 1);
    await call(store, 'touch', 'signed', data); assert.equal(records.get('signed').expires, 0);
    assert.equal(await call(store, 'length'), 1);
    assert.equal((await call(store, 'all'))[0].user.id, 1);
    await call(store, 'destroy', 'signed'); assert.equal(await call(store, 'get', 'signed'), null);
    await call(store, 'touch', 'signed', data); assert.equal(await call(store, 'get', 'signed'), null);
    assert.ok(queries.some(query => query.sql.includes('expires<>0')));
  } finally { await store.close(); }
});
