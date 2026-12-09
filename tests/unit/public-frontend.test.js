'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { serveWikiAsset } = require('../../scripts/public-frontend');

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
