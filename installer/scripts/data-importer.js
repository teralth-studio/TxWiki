'use strict';

const crypto = require('node:crypto');
const mysql = require('mysql2/promise');
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_ROWS = 100000;
const columns = {
  spaces: ['slug', 'name', 'titles', 'icon', 'logo', 'sort_order', 'home_page_slug', 'created_at'],
  roles: ['role_key', 'name', 'color', 'permissions', 'is_system', 'created_at'],
  categories: ['id', 'space_slug', 'parent_id', 'icon', 'sort_order', 'is_open', 'names'],
  pages: ['id', 'space_slug', 'category_id', 'slug', 'icon', 'page_type', 'redirect_url', 'publication_status', 'is_wip', 'tags', 'sort_order', 'titles', 'content', 'updated_at'],
  page_revisions: ['id', 'space_slug', 'page_slug', 'category_id', 'icon', 'page_type', 'redirect_url', 'publication_status', 'is_wip', 'tags', 'sort_order', 'titles', 'content', 'page_updated_at', 'revision_at'],
  admin_logs: ['id', 'occurred_at', 'username', 'action_key', 'detail'],
  background_job_history: ['id', 'status', 'category', 'action', 'error_code', 'created_at', 'updated_at'],
  settings: ['setting_key', 'setting_value'],
};
const jsonColumns = new Set(['titles', 'names', 'content', 'tags', 'permissions', 'setting_value']);
const allowedSettings = ['site', 'header_links', 'languages', 'language_catalog', 'backup_settings'];
const fail = message => Object.assign(new Error(message), { status: 400, code: 'SETUP_IMPORT_INVALID' });
const text = (value, length = 200) => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, length);
function parse(value, fallback) { if (value === null || value === undefined) return fallback; try { return typeof value === 'string' ? JSON.parse(value) : value; } catch { throw fail('The source database contains invalid JSON.'); } }
function id(value, optional = false) {
  if (optional && (value === null || value === undefined)) return null;
  if (!/^[1-9]\d{0,14}$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw fail('The source database contains an invalid record ID.');
  return Number(value);
}
function slug(value, length = 150) {
  if (typeof value !== 'string' || !value || value.length > length || /[\/\\\x00-\x20?#]/.test(value)) throw fail('The source database contains an invalid page or space path.');
  return value;
}
function date(value) {
  if (value === null || value === undefined) return null;
  const candidate = value instanceof Date ? value : new Date(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(String(value)) ? String(value).replace(' ', 'T') + 'Z' : value);
  if (!Number.isFinite(candidate.getTime())) throw fail('The source database contains an invalid date.');
  return candidate.toISOString().slice(0, 19).replace('T', ' ');
}
function translations(value, clean = item => text(item, 200)) {
  const source = parse(value, {});
  if (!source || typeof source !== 'object' || Array.isArray(source) || Object.keys(source).length > 256) throw fail('The source database contains invalid translations.');
  return Object.fromEntries(Object.entries(source).map(([language, content]) => {
    if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})*$/.test(language) || typeof content !== 'string' || Buffer.byteLength(content) > 2 * 1024 * 1024) throw fail('The source database contains invalid translated content.');
    return [language, clean(content)];
  }));
}
function url(value, optional = true) {
  if (!value && optional) return null;
  const source = String(value || '');
  if (source.length > 2048 || /[\x00-\x20\\]/.test(source)) throw fail('The source database contains an invalid link.');
  if (/^\/(?!\/)/.test(source)) return source;
  let parsed;
  try { parsed = new URL(source); } catch { throw fail('The source database contains an invalid link.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw fail('The source database contains an unsafe link.');
  return source;
}
function sixMonthsAgo(now) { const value = new Date(now); value.setUTCMonth(value.getUTCMonth() - 6); return date(value); }

async function readSource(credentials, { onProgress = () => {}, connect = options => mysql.createConnection(options), now = new Date(), signal } = {}) {
  if (credentials.type !== 'mysql') throw fail('Only MySQL/MariaDB databases can be imported.');
  if (signal?.aborted) throw fail('The import was cancelled.');
  const connection = await connect({ host: credentials.host, port: credentials.port, user: credentials.user,
    password: credentials.password, database: credentials.database, ssl: credentials.ssl ? { rejectUnauthorized: true } : undefined,
    connectTimeout: 8000, timezone: 'Z', dateStrings: true, supportBigNumbers: true, bigNumberStrings: true });
  const snapshot = { tables: {}, capturedAt: date(now) }; let bytes = 0;
  const abort = () => connection.destroy?.();
  const timeout = setTimeout(abort, 120000); timeout.unref();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    if (signal?.aborted) throw fail('The import was cancelled.');
    await connection.query("SET time_zone = '+00:00'");
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('SET TRANSACTION READ ONLY');
    await connection.beginTransaction();
    const tables = Object.keys(columns);
    const [metadata] = await connection.query(`SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${tables.map(() => '?').join(',')})`, tables);
    for (const required of ['spaces', 'categories', 'pages', 'settings']) if (!metadata.some(row => row.TABLE_NAME === required)) throw fail('This database does not contain a supported TxWiki installation.');
    onProgress({ progress: 0, stage: 'connecting' });
    for (const [index, table] of tables.entries()) {
      const available = new Set(metadata.filter(row => row.TABLE_NAME === table).map(row => row.COLUMN_NAME));
      const selected = columns[table].filter(column => available.has(column));
      const rows = []; snapshot.tables[table] = rows;
      if (selected.length) {
        const timeColumn = table === 'admin_logs' ? 'occurred_at' : table === 'background_job_history' ? 'created_at' : null;
        if (timeColumn && !available.has(timeColumn)) throw fail('The source history does not contain its date column.');
        const where = timeColumn ? ` WHERE \`${timeColumn}\`>=?` : table === 'settings' ? ` WHERE setting_key IN (${allowedSettings.map(() => '?').join(',')})` : '';
        const values = timeColumn ? [sixMonthsAgo(now)] : table === 'settings' ? allowedSettings : [];
        const selection = selected.map(column => jsonColumns.has(column)
          ? `CASE WHEN OCTET_LENGTH(\`${column}\`)>2097152 THEN NULL ELSE \`${column}\` END AS \`${column}\`` : `\`${column}\``).join(',');
        const order = table === 'spaces' ? 'slug' : table === 'roles' ? 'role_key' : table === 'settings' ? 'setting_key' : 'id';
        if (!available.has(order)) throw fail('The source database is missing a required record identifier.');
        for (let offset = 0; ; offset += 20) {
          const [batch] = await connection.query({ sql: `SELECT ${selection} FROM \`${table}\`${where} ORDER BY \`${order}\` LIMIT ? OFFSET ?`, values: [...values, 20, offset], timeout: 15000 });
          for (const row of batch) {
            bytes += Buffer.byteLength(JSON.stringify(row));
            if (bytes > MAX_BYTES || rows.length >= MAX_ROWS) throw fail('The import exceeds the safe data limit. No data has been installed.');
            for (const column of ['content', 'names', 'titles']) if (selected.includes(column) && row[column] === null && !(table === 'spaces' && column === 'titles')) throw fail('A source document exceeds the safe size limit or contains missing content.');
            rows.push(row);
          }
          if (batch.length < 20) break;
        }
      }
      onProgress({ progress: Math.round((index + 1) / tables.length * 95), stage: table });
    }
    await connection.commit();
    return snapshot;
  } catch (error) { await connection.rollback().catch(() => {}); throw error; }
  finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); await connection.end().catch(() => connection.destroy?.()); }
}

function normalizeSnapshot(snapshot, { cleanHtml }) {
  if (!snapshot?.tables || Object.keys(columns).some(table => !Array.isArray(snapshot.tables[table]) || snapshot.tables[table].some(row => !row || typeof row !== 'object' || Array.isArray(row))))
    throw fail('The source database returned invalid records.');
  const source = snapshot.tables;
  const tables = {};
  tables.spaces = source.spaces.map(row => ({ slug: slug(row.slug, 100), name: text(row.name, 120), titles: JSON.stringify(translations(row.titles, item => text(item, 120))),
    icon: text(row.icon || 'fa-book-open', 80), logo: row.logo ? url(row.logo) : null, sort_order: Number(row.sort_order) || 0,
    home_page_slug: row.home_page_slug ? slug(row.home_page_slug) : null, ...(row.created_at ? { created_at: date(row.created_at) } : {}) }));
  const spaces = new Set(tables.spaces.map(row => row.slug));
  tables.roles = source.roles.map(row => {
    const permissions = parse(row.permissions, []);
    if (!/^[a-z0-9_-]{1,64}$/.test(row.role_key) || !/^#[a-f0-9]{6}$/i.test(row.color || '') || !Array.isArray(permissions) || permissions.length > 256 || permissions.some(value => typeof value !== 'string' || !/^[a-z][a-z0-9_.:-]{0,100}$/.test(value))) throw fail('The source database contains an invalid role.');
    return { role_key: row.role_key, name: text(row.name, 80), color: row.color, permissions: JSON.stringify(permissions), is_system: Number(Boolean(Number(row.is_system))), ...(row.created_at ? { created_at: date(row.created_at) } : {}) };
  });
  const categories = source.categories.map(row => ({ id: id(row.id), space_slug: slug(row.space_slug, 100), parent_id: id(row.parent_id, true), icon: text(row.icon || 'fa-file-lines', 80),
    sort_order: Number(row.sort_order) || 0, is_open: row.is_open === undefined ? 1 : Number(Boolean(Number(row.is_open))), names: JSON.stringify(translations(row.names, item => text(item, 200))) }));
  const categoryMap = new Map(categories.map(row => [row.id, row]));
  if (categoryMap.size !== categories.length) throw fail('The source categories contain a duplicate ID.');
  tables.categories = []; const children = new Map(), queue = [];
  for (const row of categories) {
    if (!spaces.has(row.space_slug) || row.parent_id && categoryMap.get(row.parent_id)?.space_slug !== row.space_slug) throw fail('A source category has an invalid parent or space.');
    if (!row.parent_id) queue.push({ row, depth: 0 });
    else { const list = children.get(row.parent_id) || []; list.push(row); children.set(row.parent_id, list); }
  }
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const { row, depth } = queue[cursor];
    if (depth > 50) throw fail('The source categories exceed the supported nesting depth.');
    tables.categories.push(row);
    for (const child of children.get(row.id) || []) queue.push({ row: child, depth: depth + 1 });
  }
  if (tables.categories.length !== categories.length) throw fail('The source categories contain a cycle.');
  function page(row, revision = false) {
    if (row.page_type !== undefined && row.page_type !== null && !['content', 'redirect'].includes(row.page_type)) throw fail('The source database contains an unsupported page type.');
    if (row.publication_status !== undefined && row.publication_status !== null && !['draft', 'published'].includes(row.publication_status)) throw fail('The source database contains an invalid publication status.');
    const space = slug(row.space_slug, 100);
    if (!spaces.has(space)) throw fail('A source page refers to a missing space.');
    const category = id(row.category_id, true);
    if (!revision && category && categoryMap.get(category)?.space_slug !== space) throw fail('A source page refers to an invalid category.');
    const tags = parse(row.tags, []);
    if (!Array.isArray(tags) || tags.length > 20 || tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.length > 50 || /[<>\x00-\x1f\x7f]/.test(tag))) throw fail('The source database contains invalid page tags.');
    const value = { id: id(row.id), space_slug: space, category_id: category, icon: text(row.icon || 'fa-file-lines', 80), page_type: row.page_type === 'redirect' ? 'redirect' : 'content',
      redirect_url: row.page_type === 'redirect' ? url(row.redirect_url, false) : null, publication_status: row.publication_status === 'draft' ? 'draft' : 'published', is_wip: Number(Boolean(Number(row.is_wip))),
      tags: JSON.stringify(tags), sort_order: Number(row.sort_order) || 0, titles: JSON.stringify(translations(row.titles)),
      content: JSON.stringify(translations(row.content, html => cleanHtml(html, { internalNotes: true, iframe: true }))), updated_by: null };
    return revision ? { ...value, page_slug: slug(row.page_slug), revision_by: null, ...(row.page_updated_at ? { page_updated_at: date(row.page_updated_at) } : {}), ...(row.revision_at ? { revision_at: date(row.revision_at) } : {}) }
      : { ...value, slug: slug(row.slug), ...(row.updated_at ? { updated_at: date(row.updated_at) } : {}) };
  }
  tables.pages = source.pages.map(row => page(row));
  tables.page_revisions = source.page_revisions.map(row => page(row, true));
  tables.admin_logs = source.admin_logs.map(row => ({ id: id(row.id), occurred_at: date(row.occurred_at), actor_user_id: null,
    username: text(row.username, 60), action_key: text(row.action_key, 80), detail: text(row.detail, 180) }));
  tables.background_job_history = source.background_job_history.map(row => {
    if (!['queued', 'running', 'success', 'error'].includes(row.status)) throw fail('The source database contains an invalid job status.');
    return { id: id(row.id), status: row.status, category: text(row.category, 40), action: text(row.action, 120), error_code: row.error_code ? /^[A-Za-z0-9_.:-]{1,100}$/.test(row.error_code) ? row.error_code : 'IMPORTED_JOB_ERROR' : null,
      created_at: date(row.created_at), updated_at: date(row.updated_at || row.created_at) };
  });
  const settings = Object.fromEntries(source.settings.map(row => [row.setting_key, parse(row.setting_value, {})]));
  const site = settings.site || {}, selectedSite = {};
  const zone = site.timeZone || settings.backup_settings?.timeZone;
  if (zone) { try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(); } catch { throw fail('The source database contains an invalid time zone.'); } selectedSite.timeZone = zone; }
  if (site.sidebarLabel) selectedSite.sidebarLabel = text(site.sidebarLabel, 80);
  if (site.wipContent) selectedSite.wipContent = translations(site.wipContent, html => cleanHtml(html, { internalNotes: true }));
  if (site.seo && typeof site.seo === 'object') {
    selectedSite.seo = {};
    for (const key of ['description', 'socialTitle', 'socialDescription']) if (typeof site.seo[key] === 'string') selectedSite.seo[key] = text(site.seo[key], 1000);
    if (typeof site.seo.indexable === 'boolean') selectedSite.seo.indexable = site.seo.indexable;
    if (site.seo.canonicalBase) selectedSite.seo.canonicalBase = url(site.seo.canonicalBase);
  }
  tables.settings = [{ setting_key: 'site', setting_value: JSON.stringify(selectedSite) }];
  const sourceLanguages = parse(settings.languages, []), sourceCatalog = parse(settings.language_catalog, []);
  if (!Array.isArray(sourceLanguages) || !Array.isArray(sourceCatalog) || sourceCatalog.length > 512 || sourceLanguages.length > 256) throw fail('The source language configuration is invalid.');
  const catalog = new Map();
  for (const entry of sourceCatalog) {
    if (!entry || !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})*$/.test(entry.code || '') || typeof entry.name !== 'string') throw fail('The source language configuration is invalid.');
    catalog.set(entry.code.toLowerCase(), { code: entry.code, name: text(entry.name, 80), enabled: entry.enabled === true });
  }
  for (const code of [...sourceLanguages, 'en', 'es']) {
    if (typeof code !== 'string' || !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})*$/.test(code)) throw fail('The source language configuration is invalid.');
    const entry = catalog.get(code.toLowerCase());
    let name; try { name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code); } catch { name = code; }
    catalog.set(code.toLowerCase(), { code, name: entry?.name || name || code, enabled: true });
  }
  tables.settings.push({ setting_key: 'language_catalog', setting_value: JSON.stringify([...catalog.values()]) },
    { setting_key: 'languages', setting_value: JSON.stringify([...catalog.values()].filter(entry => entry.enabled).map(entry => entry.code)) });
  if (settings.header_links) {
    if (!Array.isArray(settings.header_links) || settings.header_links.length > 100) throw fail('The source navigation is invalid.');
    const links = settings.header_links.map(row => ({ id: text(row.id || crypto.randomUUID(), 64), titles: translations(row.titles), url: url(row.url, false), icon: text(row.icon || 'none', 80), external: /^https?:/.test(row.url) }));
    tables.settings.push({ setting_key: 'header_links', setting_value: JSON.stringify(links) });
  }
  return { tables, capturedAt: snapshot.capturedAt };
}

async function applySnapshot(connection, snapshot, { siteName, logo = '', favicon = '/assets/favicon.svg', onProgress = () => {} } = {}) {
  for (const table of ['users', 'background_jobs', ...Object.keys(columns)]) {
    const [rows] = await connection.query(`SELECT COUNT(*) AS total FROM \`${table}\``);
    if (Number(rows[0].total)) throw fail('Choose an empty destination database to import data. Existing data has not been changed.');
  }
  const entries = Object.entries(snapshot.tables); let done = 0;
  const total = entries.reduce((sum, [, rows]) => sum + rows.length, 0);
  for (const [table, rows] of entries) {
    if (!Object.hasOwn(columns, table)) throw fail('The import contains an unsupported table.');
    for (const record of rows) {
      const row = { ...record };
      if (table === 'settings' && row.setting_key === 'site') row.setting_value = JSON.stringify({ ...parse(row.setting_value, {}), name: siteName, logo, favicon });
      const names = Object.keys(row);
      const allowed = new Set([...columns[table], 'updated_by', 'revision_by', 'actor_user_id']);
      if (!names.length || names.some(name => !allowed.has(name))) throw fail('The import contains an unsupported column.');
      await connection.execute(`INSERT INTO \`${table}\` (${names.map(name => '`' + name + '`').join(',')}) VALUES (${names.map(() => '?').join(',')})`, names.map(name => row[name]));
      onProgress({ progress: Math.round(++done / Math.max(total, 1) * 100), stage: table });
    }
  }
}

class ImportSessions {
  constructor({ cleanHtml, capture = readSource, clock = Date.now }) {
    this.cleanHtml = cleanHtml; this.capture = capture; this.clock = clock; this.items = new Map(); this.running = false;
    this.timer = setInterval(() => this.expire(), 60000); this.timer.unref();
  }
  expire() { for (const [token, item] of this.items) if (item.expires <= this.clock()) this.items.delete(token); }
  async create(credentials, onProgress, { signal } = {}) {
    if (this.running) throw fail('Another import is already running.');
    this.running = true;
    try {
      const snapshot = normalizeSnapshot(await this.capture(credentials, { onProgress, signal }), { cleanHtml: this.cleanHtml });
      if (signal?.aborted) throw fail('The import was cancelled.');
      if (Buffer.byteLength(JSON.stringify(snapshot)) > MAX_BYTES) throw fail('The import exceeds the safe data limit. No data has been installed.');
      this.expire(); if (this.items.size >= 2) this.items.delete(this.items.keys().next().value);
      const token = crypto.randomBytes(32).toString('hex'); this.items.set(token, { snapshot, expires: this.clock() + 30 * 60000 });
      return token;
    } finally { this.running = false; }
  }
  get(token) {
    this.expire();
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !this.items.has(token)) throw fail('The import has expired. Go back to Import data and import the source again.');
    return this.items.get(token).snapshot;
  }
  remove(token) { this.items.delete(token); }
  close() { clearInterval(this.timer); this.items.clear(); }
}

module.exports = { readSource, normalizeSnapshot, applySnapshot, sixMonthsAgo, MAX_BYTES, ImportSessions };
