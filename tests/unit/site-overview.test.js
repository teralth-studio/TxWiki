'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readOverview } = require('../../scripts/site/overview');

const installed = '2026-11-14T13:00:00.000Z';

function overview({ settings = [], spaceCreatedAt, failures = new Set() } = {}) {
  const writes = [];
  const queries = [];
  const result = readOverview({
    query: async (sql, params) => {
      queries.push(sql);
      if (sql.includes("IN ('site_access','site_created_at')")) return settings;
      if (sql.startsWith('SELECT created_at FROM spaces')) return spaceCreatedAt ? [{ created_at: spaceCreatedAt }] : [];
      if (sql.startsWith('INSERT IGNORE INTO settings')) writes.push(params[0]);
      if (sql.includes('FROM admin_logs') && failures.has('audit')) throw Object.assign(new Error('missing table'), { code: 'ER_NO_SUCH_TABLE' });
      if (sql.includes('FROM background_job_history') && failures.has('jobs')) throw Object.assign(new Error('missing table'), { code: 'ER_NO_SUCH_TABLE' });
      if (sql.includes('FROM users')) return [{ username: 'Member', occurredAt: installed }];
      return [];
    },
    canReadActivity: true,
    checkStorage: async () => {},
    proxy: { configured: false, secure: false },
    backups: { enabled: true, hasBackup: null },
  });
  return { result, writes, queries };
}

test('Overview accepts creation dates decoded by MySQL and encoded as JSON', async () => {
  for (const value of [installed, JSON.stringify(installed), new Date(installed)]) {
    const { result, queries } = overview({ settings: [{ setting_key: 'site_created_at', setting_value: value }] });
    assert.equal((await result).createdAt, installed);
    assert.ok(!queries.some(sql => sql.includes('FROM spaces')));
  }
});

test('Overview uses the original space date if the setting cannot be read or was never saved', async () => {
  const spaceCreatedAt = '2026-11-14 13:00:00';
  const invalid = overview({ settings: [{ setting_key: 'site_created_at', setting_value: 'invalid' }], spaceCreatedAt });
  assert.equal((await invalid.result).createdAt, installed);
  assert.deepEqual(invalid.writes, []);

  const missing = overview({ spaceCreatedAt });
  assert.equal((await missing.result).createdAt, installed);
  assert.deepEqual(missing.writes, [JSON.stringify(installed)]);
  assert.equal((await overview().result).createdAt, null);
});

test('Overview preserves available cards when jobs and audit activity cannot be loaded', async () => {
  const { result } = overview({
    settings: [{ setting_key: 'site_access', setting_value: 'invalid' }],
    failures: new Set(['jobs', 'audit']),
  });
  const data = await result;
  assert.equal(data.visibility, 'unknown');
  assert.equal(data.health.jobs, 'unknown');
  assert.equal(data.health.backups, 'unknown');
  assert.equal(data.health.reverseProxy, 'notConfigured');
  assert.equal(data.attention.backupMissing, false);
  assert.deepEqual(data.recent, [{ username: 'Member', occurredAt: installed, actionKey: 'account.register' }]);
});
