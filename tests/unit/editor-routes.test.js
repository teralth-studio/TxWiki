const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  express = require('express');
const { SqlitePool } = require('../../scripts/database'),
  editorContent = require('../../scripts/editor-content');
const { registerEditorRoutes } = require('../../scripts/editor-routes'),
  { registerPublicationRoutes } = require('../../scripts/page-publication'),
  { registerAttachmentRoutes } = require('../../scripts/editor-attachments');

test('editor conversions and page writes are rate limited before expensive work', async () => {
  const app = express();
  app.use(express.json());
  const allow = (_req, _res, next) => next();
  registerEditorRoutes(app, {
    query: async () => [],
    auth: allow,
    requirePermission: () => allow,
    activeSpace: () => 'main',
    safePageContent: (value) => value,
    editorCapabilities: async () => ({ sourceCode: true, internalNotes: false }),
  });
  app.put('/api/admin/pages/example', (_req, res) => res.sendStatus(204));
  app.post('/api/admin/pages/preview', (_req, res) => res.sendStatus(204));
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    for (let index = 0; index < 61; index++) {
      const response = await fetch(origin + '/api/admin/pages/preview', { method: 'POST' });
      assert.equal(response.status, 204);
    }
    for (let index = 0; index < 30; index++)
      assert.equal(
        (
          await fetch(origin + '/api/admin/editor/source', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ html: '<p>Safe</p>' }),
          })
        ).status,
        200,
      );
    assert.equal(
      (
        await fetch(origin + '/api/admin/editor/source', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ html: '<p>Safe</p>' }),
        })
      ).status,
      429,
    );
    for (let index = 0; index < 60; index++)
      assert.equal((await fetch(origin + '/api/admin/pages/example', { method: 'PUT' })).status, 204);
    assert.equal((await fetch(origin + '/api/admin/pages/example', { method: 'PUT' })).status, 429);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
test('editor endpoints enforce current roles, production CSRF, note privacy, space scope and download boundaries', async () => {
  const pool = new SqlitePool(':memory:');
  let server;
  try {
    for (const sql of fs
      .readFileSync('databases/schemas/schema.sqlite.sql', 'utf8')
      .split(';')
      .map((sql) => sql.trim())
      .filter(Boolean))
      await pool.query(sql);
    const query = async (sql, params = []) => (await pool.query(sql, params))[0];
    await query(
      "INSERT INTO users(id,username,email,password_hash,role) VALUES(1,'Admin','admin@example.test','unused','administrator'),(2,'Writer','private@example.test','unused','writer'),(3,'Reader','reader@example.test','unused','user')",
    );
    await query(
      "INSERT INTO spaces(slug,name,icon,sort_order) VALUES('main','Main','fa-book',0),('other','Other','fa-book',1)",
    );
    const secret = 'UNIQUE_PRIVATE_NOTE_7814',
      body =
        '<h1>Public</h1><aside data-internal="true"><p>' +
        secret +
        '</p><img src="https://private.example.test/secret.png"></aside><span data-spoiler="true">SPOILER_SECRET</span><p>Visible body</p>';
    await query(
      'INSERT INTO pages(id,space_slug,slug,titles,content,publication_status,is_wip) VALUES(1,?,?,?,?,?,0)',
      ['main', 'home', JSON.stringify({ en: 'Home' }), JSON.stringify({ en: body }), 'published'],
    );
    await query(
      'INSERT INTO pages(id,space_slug,slug,titles,content,publication_status,is_wip) VALUES(2,?,?,?,?,?,0)',
      ['other', 'hidden', JSON.stringify({ en: 'Other' }), JSON.stringify({ en: 'Other body' }), 'published'],
    );
    const app = express();
    app.use(express.json({ limit: '3mb' }));
    app.use((req, res, next) => {
      req.session = {
        user: req.get('x-test-user') ? { id: Number(req.get('x-test-user')) } : null,
        csrfToken: 'fixture-token',
      };
      next();
    });
    const source = fs.readFileSync('server.js', 'utf8');
    const start = source.indexOf("app.use('/api', (req, res, next) => {");
    const end = source.indexOf('const imageUploadLimitValue', start);
    vm.runInNewContext(source.slice(start, end), { app, URL });
    const auth = (req, res, next) => (req.session.user ? next() : res.sendStatus(401)),
      canUser = async (id) => {
        const [user] = await query('SELECT role FROM users WHERE id=?', [id]);
        return user && ['administrator', 'writer'].includes(user.role);
      },
      requirePermission = () => async (req, res, next) =>
        (await canUser(req.session.user.id)) ? next() : res.sendStatus(403),
      activeSpace = (req) => req.get('x-wiki-space') || 'main';
    const editorCapabilities = async (req) =>
      editorContent.capabilities(
        (await query('SELECT role FROM users WHERE id=?', [req.session.user.id]))[0],
      );
    const safePageContent = (value) => editorContent.contentMap(value);
    registerEditorRoutes(app, {
      query,
      auth,
      requirePermission,
      activeSpace,
      safePageContent,
      editorCapabilities,
    });
    registerPublicationRoutes(app, {
      query,
      auth,
      requirePermission,
      activeSpace,
      safePageContent,
      safeEditorContent: async (req, value) =>
        editorContent.contentMap(value, { internalNotes: (await editorCapabilities(req)).internalNotes }),
    });
    registerAttachmentRoutes(app, { auth, requirePermission, query, activeSpace, canUser });
    app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
    server = await new Promise((resolve) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const request = (path, role = 1, body, extra = {}) =>
      fetch(origin + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          ...(role ? { 'x-test-user': String(role) } : {}),
          'content-type': 'application/json',
          'x-csrf-token': 'fixture-token',
          origin,
          ...extra,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    assert.equal((await request('/api/admin/editor/source', 0, { html: '<p>x</p>' })).status, 401);
    assert.equal((await request('/api/admin/editor/source', 2, { html: '<p>x</p>' })).status, 403);
    assert.equal(
      (await request('/api/admin/editor/source', 1, { html: '<p>x</p>' }, { origin: 'https://evil.test' }))
        .status,
      403,
    );
    assert.equal(
      (await request('/api/admin/editor/source', 1, { html: '<p>x</p>' }, { 'x-csrf-token': 'wrong' }))
        .status,
      403,
    );
    const clean = await (
      await request('/api/admin/editor/source', 1, {
        html: '<p onclick="alert(1)">Safe</p><script>alert(1)</script>',
      })
    ).json();
    assert.doesNotMatch(clean.html, /onclick|<script/);
    assert.equal(clean.changed, true);
    const adminRead = await (await request('/api/admin/pages/home')).text();
    assert.ok(adminRead.includes(secret));
    const writerRead = await (await request('/api/admin/pages/home', 2)).text();
    assert.ok(!writerRead.includes(secret));
    for (const path of ['/api/page-embed/1', '/api/search?q=' + secret, '/api/search?q=SPOILER_SECRET']) {
      const response = await request(path, 0);
      assert.equal(response.status, 200);
      const text = await response.text();
      assert.ok(!text.includes(secret));
      assert.ok(!text.includes('SPOILER_SECRET'));
      assert.match(response.headers.get('cache-control'), /no-store/);
    }
    assert.equal((await request('/api/page-embed/2', 0)).status, 404);
    assert.equal((await request('/api/page-embed/2', 0, null, { 'x-wiki-space': 'other' })).status, 200);
    const mentions = await (await request('/api/admin/editor/mentions?q=Writer')).text();
    assert.ok(mentions.includes('Writer'));
    assert.ok(!mentions.includes('private@example.test'));
    const exported = await (await request('/api/admin/editor/markdown/export', 2, { html: body })).text();
    assert.ok(!exported.includes(secret));
    const blocked = await (
      await request('/api/admin/editor/check-links', 1, {
        links: ['http://127.0.0.1:' + server.address().port + '/private'],
      })
    ).json();
    assert.equal(blocked.results[0].state, 'unchecked');
    const upload = async (name, bytes) => {
      const form = new FormData();
      form.append('file', new Blob([bytes]), name);
      return fetch(origin + '/api/admin/editor/attachments', {
        method: 'POST',
        headers: { 'x-test-user': '1', 'x-csrf-token': 'fixture-token', origin },
        body: form,
      });
    };
    assert.equal((await upload('fake.pdf', 'not a pdf')).status, 400);
    assert.equal((await upload('malicious.svg', '<svg onload="alert(1)"/>')).status, 400);
    const uploaded = await upload('../guide.txt', 'Attached text');
    assert.equal(uploaded.status, 200);
    const file = await uploaded.json();
    assert.equal(file.name, 'guide.txt');
    assert.equal((await request(file.url, 0)).status, 404);
    await query('UPDATE pages SET content=? WHERE id=1', [
      JSON.stringify({ en: '<a href="' + file.url + '">Download</a>' }),
    ]);
    const download = await request(file.url, 0);
    assert.equal(download.status, 200);
    assert.equal(await download.text(), 'Attached text');
    assert.equal(download.headers.get('content-type'), 'application/octet-stream');
    assert.match(download.headers.get('content-disposition'), /^attachment/);
    const sharedFile = await (await upload('shared.txt', 'Shared attachment')).json();
    const link = '<a href="' + sharedFile.url + '">Download</a>';
    const concealed = '<div data-internal="true">' + link + '</div>';
    const writeSetting = (key, value) => query('INSERT INTO settings(setting_key,setting_value) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value', [key, JSON.stringify(value)]);
    await writeSetting('header_links', [{ type: 'page', content: { en: concealed } }]);
    await writeSetting('site', { wipContent: { en: concealed } });
    assert.equal((await request(sharedFile.url, 0)).status, 404);
    await writeSetting('header_links', [{ type: 'page', content: { en: link } }]);
    assert.equal(await (await request(sharedFile.url, 0)).text(), 'Shared attachment');
    await writeSetting('header_links', []);
    await writeSetting('site', { wipContent: { en: link } });
    assert.equal(await (await request(sharedFile.url, 0)).text(), 'Shared attachment');
    await query("UPDATE users SET role='writer' WHERE id=1");
    assert.equal((await request('/api/admin/editor/source', 1, { html: '<p>x</p>' })).status, 403);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  }
});
