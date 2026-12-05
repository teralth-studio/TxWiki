'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SqlitePool } = require('../../scripts/database');
const { cleanContent } = require('../../scripts/editor-content');
const { ensureBackgroundJobHistory } = require('../../scripts/background-job-history');
const { readSource, normalizeSnapshot, applySnapshot, ImportSessions } = require('../../installer/scripts/data-importer');
const now = new Date('2026-12-05T12:00:00Z');
function sourceData() {
  const content = JSON.stringify({ en: '<h1>Private draft</h1><script>alert(1)</script><img src="x" onerror="alert(1)"><aside data-internal="true">Staff only</aside>', es: '<h1>Borrador</h1>', fr: '<h1>Brouillon</h1>' });
  return {
    spaces: [{ slug: 'main', name: 'Docs', titles: null, home_page_slug: 'draft' }, { slug: 'guide', name: 'Guide', titles: '{"en":"Guide","fr":"Guide"}' }],
    roles: [{ role_key: 'editor', name: 'Editor', color: '#123456', permissions: '["admin.view","pages.create_edit"]', is_system: 0 }],
    categories: [{ id: 2, space_slug: 'main', parent_id: 1, names: '{"en":"Child","es":"Hija"}' }, { id: 1, space_slug: 'main', parent_id: null, names: '{"en":"Parent"}' }],
    pages: [{ id: 10, space_slug: 'main', category_id: 2, slug: 'draft', titles: JSON.stringify({ en: "Literal '); DROP TABLE users; --" }), content, publication_status: 'draft', is_wip: 1, tags: '["Team","Guide"]' },
      { id: 11, space_slug: 'guide', category_id: null, slug: 'published', titles: '{"en":"Published","es":"Publicada"}', content: '{"en":"<p>Kept</p>","es":"<p>Conservado</p>"}', publication_status: 'published' }],
    page_revisions: [{ id: 100, space_slug: 'main', page_slug: 'draft', category_id: 2, titles: '{"en":"Old title"}', content: '{"en":"<h2>Old content</h2>"}', publication_status: 'draft', is_wip: 1, tags: '["Old"]', revision_at: '2026-11-01 00:00:00' }],
    admin_logs: [{ id: 7, occurred_at: '2026-11-15 00:00:00', username: 'Alice', action_key: 'pages.update', detail: 'Updated documentation' },
      { id: 6, occurred_at: '2025-12-01 00:00:00', username: 'Old', action_key: 'pages.update', detail: 'Outside retention' }],
    background_job_history: ['error', 'queued', 'running', 'success'].map((status, index) => ({ id: 90 + index, status, category: 'SMTP', action: 'Send email', error_code: status === 'error' ? 'SMTP_FAILED' : null, created_at: '2026-11-10 00:00:00', updated_at: '2026-11-10 00:00:01' }))
      .concat([{ id: 80, status: 'error', category: 'Backups', action: 'Create backup', created_at: '2025-01-01 00:00:00' }]),
    settings: [
      { setting_key: 'site', setting_value: JSON.stringify({ timeZone: 'America/Guayaquil', sidebarLabel: 'Documentation', wipContent: { en: '<p>Under maintenance</p>', es: '<p>En mantenimiento</p>' }, seo: { description: 'Project docs', indexable: false, socialTitle: 'Project', canonicalBase: 'https://docs.example.test', socialImage: '/media/do-not-import.png' }, smtpPassword: 'not-an-imported-setting' }) },
      { setting_key: 'languages', setting_value: '["en","es","fr"]' },
      { setting_key: 'header_links', setting_value: '[{"id":"link-1","titles":{"en":"Website","es":"Sitio"},"url":"https://example.test"}]' },
      { setting_key: 'smtp', setting_value: '{"password":"must-not-be-read"}' },
    ],
    users: [{ id: 1, password_hash: 'must-not-be-read' }],
  };
}
function connector(data) {
  const calls = [], events = []; let options;
  return { calls, events, get options() { return options; }, connect: async input => {
    options = input;
    return {
      async query(query, values) {
        const sql = typeof query === 'string' ? query : query.sql, params = typeof query === 'string' ? values : query.values;
        calls.push({ sql, params });
        if (sql.includes('information_schema.COLUMNS')) return [Object.entries(data).filter(([table]) => params.includes(table)).flatMap(([table, rows]) => [...new Set(rows.flatMap(row => Object.keys(row)))].map(column => ({ TABLE_NAME: table, COLUMN_NAME: column })))];
        if (sql.startsWith('SET ')) return [[]];
        const table = sql.match(/FROM `([a-z_]+)`/)[1];
        let rows = data[table] || [];
        if (sql.includes('>=?')) rows = rows.filter(row => String(row[table === 'admin_logs' ? 'occurred_at' : 'created_at']) >= params[0]);
        if (table === 'settings') rows = rows.filter(row => params.slice(0, -2).includes(row.setting_key));
        const selected = sql.slice(7, sql.indexOf(' FROM ')).split(',').map(part => part.match(/`([a-z_]+)`$/)[1]);
        rows = rows.slice(params.at(-1), params.at(-1) + params.at(-2));
        return [rows.map(row => Object.fromEntries(selected.map(column => [column, row[column] ?? null])))];
      },
      async beginTransaction() { events.push('begin'); }, async commit() { events.push('commit'); }, async rollback() { events.push('rollback'); }, async end() { events.push('end'); }, destroy() { events.push('destroy'); },
    };
  } };
}
async function capture(data = sourceData()) {
  const source = connector(data), progress = [];
  const snapshot = await readSource({ type: 'mysql', host: 'db.example.test', database: "literal';DROP DATABASE other;--", user: 'reader', password: 'fixture-only', ssl: true }, { connect: source.connect, now, onProgress: item => progress.push(item.progress) });
  return { snapshot: normalizeSnapshot(snapshot, { cleanHtml: cleanContent }), source, progress };
}
function destination() {
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'txwiki-import-target-'));
  const pool = new SqlitePool(path.join(directory, 'wiki.sqlite'));
  pool.db.exec(fs.readFileSync(path.join(__dirname, '../../databases/schemas/schema.sqlite.sql'), 'utf8'));
  pool.fixtureDirectory = directory; return pool;
}

test('MySQL capture imports all requested entities, translations and recent history without credentials', async () => {
  const { snapshot, source, progress } = await capture();
  assert.equal(source.options.ssl.rejectUnauthorized, true);
  assert.ok(source.calls.every(call => !call.sql.includes(source.options.database)));
  assert.ok(source.calls.some(call => call.sql.includes('SET TRANSACTION READ ONLY')));
  assert.deepEqual(source.events, ['begin', 'commit', 'end']);
  assert.ok(progress.every((value, index) => !index || value >= progress[index - 1]));
  assert.equal(snapshot.tables.pages.length, 2); assert.equal(snapshot.tables.page_revisions.length, 1);
  assert.equal(snapshot.tables.admin_logs.length, 1); assert.equal(snapshot.tables.background_job_history.length, 4);
  const serialized = JSON.stringify(snapshot);
  assert.doesNotMatch(serialized, /must-not-be-read|not-an-imported-setting|do-not-import\.png/);
  const content = JSON.parse(snapshot.tables.pages[0].content);
  assert.ok(content.fr.includes('Brouillon')); assert.doesNotMatch(content.en, /<script|onerror=/); assert.match(content.en, /data-internal/);
  const site = JSON.parse(snapshot.tables.settings.find(row => row.setting_key === 'site').setting_value);
  assert.equal(site.timeZone, 'America/Guayaquil'); assert.equal(site.seo.indexable, false); assert.equal(site.seo.socialImage, undefined);
});

test('destination import preserves drafts, WIP, tags, revision IDs and job history while using bound values', async () => {
  const { snapshot } = await capture(); const pool = destination();
  let connection;
  try {
    connection = await pool.getConnection(); await connection.beginTransaction();
    await applySnapshot(connection, snapshot, { siteName: 'Restored wiki' }); await connection.commit();
    const [pages] = await pool.query('SELECT id,publication_status,is_wip,tags,titles,updated_by FROM pages ORDER BY id');
    assert.equal(pages[0].id, 10); assert.equal(pages[0].publication_status, 'draft'); assert.equal(pages[0].is_wip, 1);
    assert.deepEqual(JSON.parse(pages[0].tags), ['Team', 'Guide']); assert.equal(pages[0].updated_by, null);
    assert.match(pages[0].titles, /DROP TABLE users/); assert.equal((await pool.query('SELECT COUNT(*) AS total FROM users'))[0][0].total, 0);
    assert.equal((await pool.query('SELECT id FROM page_revisions'))[0][0].id, 100);
    assert.equal((await pool.query('SELECT parent_id FROM categories WHERE id=2'))[0][0].parent_id, 1);
    await ensureBackgroundJobHistory(pool, 'sqlite');
    const [result] = await pool.execute("INSERT INTO background_jobs (job_type,payload) VALUES ('backup','{}')");
    assert.ok(result.insertId > 93); await ensureBackgroundJobHistory(pool, 'sqlite');
    assert.equal((await pool.query('SELECT status FROM background_job_history WHERE id=90'))[0][0].status, 'error');
    await assert.rejects(applySnapshot(pool, snapshot, { siteName: 'Overwrite attempt' }), /empty destination/);
    assert.equal((await pool.query('SELECT COUNT(*) AS total FROM pages'))[0][0].total, 2);
  } finally {
    if (connection) { await connection.rollback().catch(() => {}); connection.release(); }
    await pool.end();
    assert.equal(path.dirname(pool.fixtureDirectory), require('node:os').tmpdir());
    assert.ok(path.basename(pool.fixtureDirectory).startsWith('txwiki-import-target-'));
    fs.rmSync(pool.fixtureDirectory, { recursive: true, force: true });
  }
});

test('invalid source hierarchy, publication states and unsafe links fail before installation', async () => {
  const cycle = sourceData(); cycle.categories[1].parent_id = 2; await assert.rejects(capture(cycle), /cycle/);
  const privateState = sourceData(); privateState.pages[0].publication_status = 'unknown-private'; await assert.rejects(capture(privateState), /publication status/);
  const links = sourceData(); links.settings.find(row => row.setting_key === 'header_links').setting_value = '[{"url":"javascript:alert(1)","titles":{"en":"Unsafe"}}]'; await assert.rejects(capture(links), /unsafe link/);
  let connected = false;
  await assert.rejects(readSource({ type: 'sqlite' }, { connect: () => { connected = true; } }), /Only MySQL/); assert.equal(connected, false);
});

test('import sessions expire and cancelled imports cannot leave usable snapshots', async () => {
  const raw = sourceData(); let clock = 100;
  const tables = Object.fromEntries(Object.keys(raw).filter(key => key !== 'users').map(key => [key, raw[key].filter(row => key !== 'settings' || row.setting_key !== 'smtp')]));
  const sessions = new ImportSessions({ cleanHtml: cleanContent, clock: () => clock, capture: async () => ({ tables, capturedAt: now.toISOString() }) });
  try {
    const token = await sessions.create({ type: 'mysql' }, () => {}); assert.equal(sessions.get(token).tables.pages.length, 2);
    clock += 31 * 60000; assert.throws(() => sessions.get(token), /expired/);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(sessions.create({}, () => {}, { signal: controller.signal }), /cancelled/);
    assert.equal(sessions.items.size, 0);
  } finally { sessions.close(); }
});
