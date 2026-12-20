const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const fs = require('node:fs');
const vm = require('node:vm');
const express = require('express');
const { publicScripts, publicStaticOnly, sendPublicHtml, preparePublicAssets } = require('../../scripts/public-scripts');

test('prepared assets negotiate compression, retain validators across encodings, and support HEAD', async t => {
  await preparePublicAssets();
  const app = express();
  app.use(publicScripts, publicStaticOnly);
  app.get('/', sendPublicHtml('index.html'));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const request = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path, headers, method }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject); req.end();
  });
  const html = (await request('/')).body.toString();
  const versionedCss = html.match(/href="(\/wiki-assets\/index-[\w-]+\.css)"/)?.[1];
  assert.ok(versionedCss, 'CSS must use a new filename after an asset revision');
  const identity = await request(versionedCss, { 'Accept-Encoding': 'identity' });
  for (const encoding of ['gzip', 'br']) {
    const compressed = await request(versionedCss, { 'Accept-Encoding': encoding });
    assert.equal(compressed.status, 200);
    assert.equal(compressed.headers['content-encoding'], encoding);
    assert.match(compressed.headers.vary, /Accept-Encoding/i);
    assert.ok(compressed.body.length < identity.body.length / 2);
    assert.deepEqual(encoding === 'br' ? zlib.brotliDecompressSync(compressed.body) : zlib.gunzipSync(compressed.body), identity.body);
    assert.equal(compressed.headers.etag, identity.headers.etag);
    const head = await request(versionedCss, { 'Accept-Encoding': encoding }, 'HEAD');
    assert.equal(head.body.length, 0);
    assert.equal(head.headers['content-length'], compressed.headers['content-length']);
    const fresh = await request(versionedCss, { 'Accept-Encoding': encoding, 'If-None-Match': identity.headers.etag });
    assert.equal(fresh.status, 304);
    assert.equal(fresh.body.length, 0);
  }
  const refused = await request(versionedCss, { 'Accept-Encoding': 'identity;q=0, gzip;q=0, br;q=0' });
  assert.equal(refused.status, 406);
  const plain = await request(versionedCss, { 'Accept-Encoding': 'gzip;q=0, br;q=0, identity;q=1' });
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.deepEqual(plain.body, identity.body);
  const currentCss = await request(versionedCss);
  assert.equal(currentCss.status, 200);
  assert.match(currentCss.headers['cache-control'], /immutable/);
  assert.match(currentCss.body.toString(), /\.tx-prose/);
  assert.equal((await request('/wiki-assets/index-00000000.css')).status, 404);
  assert.equal((await request('/styles.css')).status, 404);
  assert.match(html, /src="\/wiki-assets\/index-[\w-]+\.js"/);
});

const source = fs.readFileSync(require.resolve('../../server.js'), 'utf8').replace(/\r\n/g, '\n');
test('checking any permission uses one database read and sees later role revocations', async () => {
  let count = 0, granted = ['pages.delete'];
  const start = source.indexOf('async function canUser('), end = source.indexOf('\nconst requirePermission', start);
  const context = { roleGrants: require('../../scripts/account-permissions').roleGrants, query: async () => { count++; return [{ role: 'editor', is_primary_admin: false, permissions: JSON.stringify(granted) }]; } };
  vm.runInNewContext(source.slice(start, end), context);
  assert.equal(await context.canUser(1, ['pages.create_edit', 'pages.delete']), true);
  assert.equal(count, 1);
  granted = [];
  assert.equal(await context.canUser(1, ['pages.create_edit', 'pages.delete']), false);
  assert.equal(count, 2);
});

test('configuration loads independent settings, spaces, and theme reads concurrently', async () => {
  let handler;
  const pending = [], calls = [];
  const defer = (name, value) => { calls.push(name); return new Promise(resolve => pending.push(() => resolve(value))); };
  const context = {
    app: { get: (_path, callback) => { handler = callback; } },
    query: sql => sql.includes('FROM spaces') ? defer('spaces', []) : defer('settings', [{
      setting_key: 'site',
      setting_value: JSON.stringify({ wipContent: { en: '<p>Public notice</p><aside data-internal="true">Private note</aside>' } }),
    }]),
    safePageContent: require('../../scripts/editor-content').contentMap,
    resolveThemeState: () => defer('theme', { saved: { active: 'default' }, definition: {}, values: {} }),
    json: JSON.parse, backupTimeZone: 'UTC', defaultLanguageCatalog: [], process: { env: {} },
    HEADER_LINK_LIMIT: 5, publicThemeView: () => ({}), publicCaptchaConfig: () => ({}), normalizeHeaderLinks: () => [],
  };
  const start = source.indexOf("app.get('/api/config'"), end = source.indexOf("\napp.get('/api/admin/captcha'", start);
  vm.runInNewContext(source.slice(start, end), context);
  let body;
  const completion = handler({}, { json: value => { body = value; } }, error => { throw error; });
  assert.deepEqual(calls, ['settings', 'spaces', 'theme']);
  pending.forEach(resolve => resolve());
  await completion;
  assert.equal(body.site.timeZone, 'UTC');
  assert.equal(body.site.name, 'Teralth Wiki');
  assert.equal(body.site.wipContent.en, '<p>Public notice</p>');
});
