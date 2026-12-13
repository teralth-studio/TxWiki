'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SqlitePool } = require('../../scripts/database');
const { ensureDashboardSchema } = require('../../scripts/dashboard-schema');
const { createStatistics, ensureStatisticsSchema } = require('../../scripts/site/statistics');
const customization = require('../../scripts/site/site-customization');

test('statistics count page views, deduplicate readers and separate searches without exposing private terms', async () => {
  const pool = new SqlitePool(':memory:');
  const query = async (...args) => (await pool.execute(...args))[0];
  try {
    await ensureDashboardSchema(pool);
    await ensureStatisticsSchema(pool);
    await ensureStatisticsSchema(pool);
    await query('CREATE TABLE users (id INTEGER PRIMARY KEY,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
    await query('CREATE TABLE pages (id INTEGER PRIMARY KEY, titles TEXT, slug TEXT, publication_status TEXT, space_slug TEXT)');
    await query('CREATE TABLE spaces (slug TEXT PRIMARY KEY, name TEXT)');
    await query('CREATE TABLE reactions (page_id INTEGER, mood TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
    await query("INSERT INTO users (id) VALUES (1)");
    await query("INSERT INTO spaces VALUES ('main','Main')");
    await query("INSERT INTO pages VALUES (1,?,'guide','published','main')", ['{"en":"Guide"}']);
    const stats = createStatistics({ query, timeZone: () => 'UTC', secret: 'test-secret' });
    await stats.viewed(1, 1, 'user:1');
    await stats.viewed(1, 1, 'user:1');
    await stats.viewed(1, null, 'anonymous');
    await stats.published(1);
    await stats.published(1);
    await stats.searched(' Gui\u0301a\t\n de_Instalación ', false);
    await stats.searched('guía de_instalación', true);
    await stats.searched('reader@example.test', true);
    await stats.searched('a'.repeat(81), true);
    await stats.searched(' '.repeat(201) + 'Guide', true);
    for (let i = 0; i < 5; i++) await query("INSERT INTO reactions (page_id,mood) VALUES (1,'happy')");
    const data = await stats.report(7);
    assert.equal(data.totals.visitors, 2);
    assert.equal(data.totals.views, 3);
    assert.equal(data.totals.activeUsers, 1);
    assert.equal(data.totals.searches, 5);
    assert.equal(data.history.at(-1).publications, 1);
    assert.deepEqual(data.searches, [{ term: 'guía de_instalación', total: 2, empty: 1 }]);
    assert.deepEqual(await query('SELECT term,total FROM site_search_totals WHERE term=?', ['']), [{ term: '', total: 3 }]);
    assert.equal(data.best[0].rate, 100);
    assert.equal(data.workspaces[0].views, 3);
    await assert.rejects(stats.report(2), { status: 400 });
  } finally { await pool.end(); }
});

test('site customization validates visual fields, announcements and destinations', () => {
  const value = {
    announcement: { enabled: true, message: 'Update available', label: 'Read more', url: 'https://example.test/notice', style: 'info' },
    links: [{ url: 'https://example.test/', titles: { en: 'Home', es: 'Inicio' } }],
    social: [{ network: 'GitHub', url: 'https://github.com/example' }], pagination: true, reactions: false,
  };
  assert.deepEqual(customization.layout(value), value);
  assert.throws(() => customization.layout({ ...value, links: [{ url: 'mailto:help@example.test', titles: { en: 'Help' } }] }), { status: 400 });
  assert.throws(() => customization.analytics({ enabled: true, measurementId: '' }), { status: 400 });
  assert.deepEqual(customization.analytics({ enabled: true, measurementId: 'g-1234abcd' }), { enabled: true, measurementId: 'G-1234ABCD' });
  assert.equal(customization.robots('User-agent: *\r\nDisallow: /example'), 'User-agent: *\nDisallow: /example');
});
