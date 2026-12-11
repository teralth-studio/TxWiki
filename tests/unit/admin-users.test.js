'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { SqlitePool } = require('../../scripts/database');
const { registerAdminUserCreation } = require('../../scripts/auth/admin-users');

test('admin creation stores the chosen role and first-login policy and restricts immediate activation to administrators', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'txwiki-admin-users-'));
  const pool = new SqlitePool(join(dir, 'test.sqlite'));
  t.after(async () => {
    await pool.end();
    rmSync(dir, { recursive: true, force: true });
  });
  const schema = readFileSync('databases/schemas/schema.sqlite.sql', 'utf8');
  pool.db.exec(schema);
  await pool.execute("INSERT INTO users (username,email,password_hash,role,is_primary_admin) VALUES ('admin','admin@example.test','unused','administrator',1),('operator','operator@example.test','unused','operator',0)");
  await pool.execute("INSERT INTO roles (role_key,name,permissions) VALUES ('operator','Operator',?),('editor','Editor',?),('user','User','[]'),('administrator','Administrator','[]')", [
    JSON.stringify(['users.create']), JSON.stringify(['pages.create_edit']),
  ]);
  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => {
    const id = Number(req.get('x-test-actor'));
    if (!id) return res.sendStatus(401);
    req.session = { user: { id } };
    next();
  };
  registerAdminUserCreation({ app, pool, auth, requirePermission: () => (_req, _res, next) => next(), limiter: (_req, _res, next) => next() });
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/admin/users';
  const details = { username: 'wiki-user', email: 'Wiki-User@Example.test', password: 'Initial-Pwd123!', fullName: 'Wiki User', roleKey: 'editor', mustChangePassword: true };
  const create = (actor, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-actor': actor }, body: JSON.stringify(body) });

  assert.equal((await create(0, details)).status, 401);
  const options = await fetch(url + '/creation-options', { headers: { 'x-test-actor': '2' } });
  const allowed = await options.json();
  assert.deepEqual(allowed.roles.map(role => role.roleKey), ['user']);
  assert.equal(allowed.canEnableUser, false);
  const adminOptions = await fetch(url + '/creation-options', { headers: { 'x-test-actor': '1' } });
  assert.equal((await adminOptions.json()).canEnableUser, true);
  assert.equal((await create(2, { ...details, roleKey: 'user', enableUser: true })).status, 403);
  assert.equal((await create(1, { ...details, enableUser: 'false' })).status, 400);
  assert.equal((await create(2, details)).status, 403);
  assert.equal((await create(1, { ...details, roleKey: ['user', 'editor'] })).status, 400);
  assert.equal((await create(1, { ...details, password: 'too-weak' })).status, 400);

  const response = await create(1, details);
  assert.equal(response.status, 201);
  const { id, ...otherFields } = await response.json();
  assert.deepEqual(otherFields, { enabled: false });
  const [[user]] = await pool.execute('SELECT * FROM users WHERE id=?', [id]);
  assert.equal(user.email, 'wiki-user@example.test');
  assert.equal(user.role, 'editor');
  assert.equal(user.must_change_password, 1);
  assert.equal(user.is_primary_admin, 0);
  assert.equal(user.verified_at, null);
  assert.ok(await bcrypt.compare(details.password, user.password_hash));
  const [[profile]] = await pool.execute('SELECT full_name FROM user_profiles WHERE user_id=?', [id]);
  assert.equal(profile.full_name, 'Wiki User');
  assert.equal((await create(1, details)).status, 409);
  const optional = await create(2, { ...details, username: 'another-user', email: 'another@example.test', roleKey: 'user', fullName: '', mustChangePassword: false });
  assert.equal(optional.status, 201);
  const [[otherUser]] = await pool.execute('SELECT must_change_password FROM users WHERE id=?', [(await optional.json()).id]);
  assert.equal(otherUser.must_change_password, 0);
  const enabled = await create(1, { ...details, username: 'trusted-user', email: 'trusted@example.test', enableUser: true });
  assert.equal(enabled.status, 201);
  const enabledAccount = await enabled.json();
  assert.equal(enabledAccount.enabled, true);
  const [[activeUser]] = await pool.execute('SELECT verified_at,must_change_password FROM users WHERE id=?', [enabledAccount.id]);
  assert.ok(activeUser.verified_at);
  assert.equal(activeUser.must_change_password, 1);
});
