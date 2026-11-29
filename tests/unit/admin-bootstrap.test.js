const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const source = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf8');
const promotionQuery = source.match(
  /"UPDATE users SET is_primary_admin=TRUE WHERE username=\? AND role='administrator' AND verified_at IS NOT NULL AND NOT EXISTS \(SELECT 1 FROM \(SELECT id FROM users WHERE is_primary_admin=TRUE\) AS primary_admin\)"/,
);

test('startup does not promote a registered user based only on the configured username', () => {
  assert.ok(promotionQuery, 'startup promotion must retain its administrator and verification predicates');
  const database = new Database(':memory:');

  try {
    database.exec(
      'CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, role TEXT, verified_at TEXT, is_primary_admin INTEGER NOT NULL DEFAULT 0)',
    );
    database
      .prepare('INSERT INTO users (username, role, verified_at) VALUES (?, ?, ?)')
      .run('configured-admin', 'user', '2026-01-01');

    database.prepare(promotionQuery[0].slice(1, -1)).run('configured-admin');

    const registeredUser = database
      .prepare('SELECT role, is_primary_admin FROM users WHERE username=?')
      .get('configured-admin');
    assert.deepEqual(registeredUser, { role: 'user', is_primary_admin: 0 });

    database
      .prepare('INSERT INTO users (username, role, verified_at) VALUES (?, ?, ?)')
      .run('existing-admin', 'administrator', '2026-01-01');
    database.prepare(promotionQuery[0].slice(1, -1)).run('existing-admin');

    const existingAdmin = database
      .prepare('SELECT role, is_primary_admin FROM users WHERE username=?')
      .get('existing-admin');
    assert.deepEqual(existingAdmin, { role: 'administrator', is_primary_admin: 1 });
  } finally {
    database.close();
  }
});
