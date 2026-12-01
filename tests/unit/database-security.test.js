'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { SqlitePool, createDatabase } = require('../../scripts/database');

test('production MySQL refuses to start without TLS enabled', () => {
  for (const DB_SSL of [undefined, 'false']) {
    assert.throws(
      () => createDatabase({ NODE_ENV: 'production', DB_TYPE: 'mysql', DB_SSL }),
      { code: 'DATABASE_TLS_REQUIRED', message: 'DB_SSL=true is required for MySQL in production.' },
    );
  }
});

test('SQLite binds untrusted values and rejects unsafe identifiers', async () => {
  const pool = new SqlitePool(':memory:');
  const payload = "'); DROP TABLE messages; --";
  try {
    await pool.execute('CREATE TABLE messages (body TEXT NOT NULL)');
    await pool.execute('INSERT INTO messages(body) VALUES(?)', [payload]);
    const [rows] = await pool.execute('SELECT body FROM messages');
    assert.deepEqual(rows, [{ body: payload }]);
    await assert.rejects(
      pool.execute('SELECT * FROM ??', ['messages; DROP TABLE messages']),
      { code: 'SQLITE_IDENTIFIER_INVALID' },
    );
    const [afterRejectedIdentifier] = await pool.execute('SELECT body FROM messages');
    assert.deepEqual(afterRejectedIdentifier, [{ body: payload }]);
  } finally {
    await pool.end();
  }
});

test('SQLite releases updater locks without an alias so a subsequent update can run', async () => {
  const pool = new SqlitePool(':memory:');
  try {
    assert.equal((await pool.query("SELECT GET_LOCK('updater-test',0) AS acquired"))[0][0].acquired, 1);
    assert.equal((await pool.query("SELECT RELEASE_LOCK('updater-test')"))[0][0].released, 1);
    assert.equal((await pool.query("SELECT GET_LOCK('updater-test',0) AS acquired"))[0][0].acquired, 1);
  } finally { await pool.end(); }
});
