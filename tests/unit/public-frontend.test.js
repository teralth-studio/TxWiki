'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { publicFile } = require('../../scripts/project-layout');
const { serveWikiAsset } = require('../../scripts/public-frontend');

test('stable theme bootstrap asset is served from the build root', async () => {
  const expected = fs.readFileSync(publicFile('wiki-build/wiki-theme.js'));
  const response = {
    set() { return this; },
    type() { return this; },
    sendStatus(status) { this.status = status; },
  };
  await serveWikiAsset(
    {},
    response,
    () => assert.fail('A stable theme asset must not reach the next handler'),
    '/wiki-theme.js',
    (_req, res, body) => { res.body = body; },
  );
  assert.equal(response.status, undefined);
  assert.deepEqual(response.body, expected);
});

test('wiki asset serving rejects traversal and nested paths before file access', () => {
  for (const url of [
    '/wiki-assets/../server.js-abcdefgh.js',
    '/wiki-assets/%2e%2e%2fserver.js-abcdefgh.js',
    '/wiki-assets/nested/app-abcdefgh.js',
    '/wiki-assets/..\\server.js-abcdefgh.js',
  ]) {
    let status;
    serveWikiAsset(
      {},
      { sendStatus(value) { status = value; } },
      () => assert.fail('Invalid paths must not reach the next handler'),
      url,
    );
    assert.equal(status, 404, url);
  }
});

test('public JavaScript is served from scripts and included in the built-in fallback', () => {
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const entry = html.match(/src="\/wiki-assets\/([\w.-]+\.js)"/)?.[1];
  assert.ok(entry);
  const relative = 'scripts/wiki-assets/' + entry;
  const path = require('node:path');
  const { createHash } = require('node:crypto');
  const file = publicFile('wiki-build/wiki-assets/' + entry);
  assert.equal(file, path.resolve(__dirname, '../..', relative));
  assert.equal(fs.existsSync(path.resolve(__dirname, '../../custom/templates/default/build/wiki-assets', entry)), false);
  const bundle = require('../../scripts/default-theme/bundle');
  assert.equal(bundle[relative].sha256, createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
});
