'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { ZipFile } = require('yazl');
const { allowedWebsiteOrigins, importWebsite, importArchive } = require('../../scripts/editor-imports');
const { registerEditorRoutes } = require('../../scripts/editor-routes');

async function encodeArchive(entries) {
  const zip = new ZipFile();
  for (const [name, value] of entries) zip.addBuffer(Buffer.from(value), name);
  zip.end();
  const chunks = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk);
  return Buffer.concat(chunks).toString('base64');
}

test('website imports require explicit HTTPS origin configuration', async () => {
  const origins = allowedWebsiteOrigins('https://docs.example.com, http://other.example.com, https://site.example.org/path');
  assert.deepEqual([...origins], ['https://docs.example.com']);
  await assert.rejects(importWebsite('https://unlisted.example.com', origins), { status: 403 });
});

test('ZIP previews retain relative page links and expose only referenced images to the importer', async () => {
  const archive = await encodeArchive([
    ['index.html', '<main><h1>Start</h1><a href="guide/next.md">Next</a><a href="http://example.test/page">HTTP</a><a href="mailto:team@example.test">Email</a><img src="images/logo.png" alt="Logo"></main>'],
    ['guide/next.md', '## Next steps'],
    ['images/logo.png', Buffer.from([137, 80, 78, 71])],
    ['misc/data.txt', 'ignored'],
  ]);
  const result = await importArchive(archive);
  assert.deepEqual(result.pages.map(page => page.path), ['guide/next.md', 'index.html']);
  assert.match(result.pages[1].html, /href="#wiki-b-import-1"/);
  assert.match(result.pages[1].html, /href="http:\/\/example\.test\/page"/);
  assert.match(result.pages[1].html, /href="mailto:team@example\.test"/);
  assert.match(result.pages[1].html, /src="\/uploads\/txwiki-import-resource\/images%2Flogo.png"/);
  assert.deepEqual(result.pages[1].resources, ['images/logo.png']);
  assert.equal(result.files['images/logo.png'].mime, 'image/png');
  assert.equal(Object.keys(result.files).length, 1);
});

test('archive conversion is limited to editors with HTML source permission', async () => {
  const handlers = new Map();
  const app = { use() {}, get() {}, post(path, ...steps) { handlers.set(path, steps); } };
  const auth = () => {};
  const permission = () => {};
  let sourceCode = false;
  registerEditorRoutes(app, {
    auth, requirePermission: name => {
      assert.equal(name, 'pages.create_edit');
      return permission;
    },
    editorCapabilities: async () => ({ sourceCode }),
  });
  const steps = handlers.get('/api/admin/editor/import/archive');
  assert.deepEqual(steps.slice(0, 2), [auth, permission]);
  const body = { archive: await encodeArchive([['index.md', 'Archive preview']]) };
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    set(_name, value) { this.cache = value; return this; },
    json(value) { this.value = value; return this; },
  };
  const next = error => { throw error; };
  await steps.at(-1)({ body }, response, next);
  assert.equal(response.statusCode, 403);
  sourceCode = true;
  await steps.at(-1)({ body }, response, next);
  assert.equal(response.cache, 'private, no-store');
  assert.match(response.value.pages[0].html, /Archive preview/);
});
