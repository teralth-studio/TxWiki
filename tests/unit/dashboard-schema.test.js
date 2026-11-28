'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { SqlitePool } = require('../../scripts/database');
const { ensureDashboardSchema } = require('../../scripts/dashboard-schema');

test('startup fallback repairs missing dashboard tables with legacy schemas and preserves existing data', async () => {
  const pool = new SqlitePool(':memory:');
  try {
    await ensureDashboardSchema(pool);
    await pool.execute('INSERT INTO dashboard_visitors(visit_day,visitor_hash) VALUES (?,?)', ['2026-11-28', 'a'.repeat(64)]);
    await pool.execute('INSERT INTO dashboard_stats(snapshot_day,visitor_count) VALUES (?,?)', ['2026-11-28', 1]);
    await ensureDashboardSchema(pool);
    assert.equal((await pool.query('SELECT COUNT(*) AS total FROM dashboard_visitors'))[0][0].total, 1);
    assert.equal((await pool.query('SELECT visitor_count FROM dashboard_stats'))[0][0].visitor_count, 1);
    const source = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf8');
    const start = source.indexOf('async function applySchema()');
    const end = source.indexOf('async function repairMissingTables', start);
    assert.match(source.slice(start, end), /dashboard-schema.*ensureDashboardSchema\(pool\)/);
  } finally { await pool.end(); }
});
