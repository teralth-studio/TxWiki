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
