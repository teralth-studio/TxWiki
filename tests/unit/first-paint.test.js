'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { withBootSkeleton } = require('../../scripts/site/first-paint');

test('boot skeleton replaces only the selected app mount and limits surface values', () => {
  const app = '<html><head></head><body><div id="app" class="mount"></div></body></html>';
  const result = withBootSkeleton(app, 'admin');
  assert.match(result, /data-boot-surface="admin"/);
  assert.match(result, /<div id="app"><\/div>/);
  assert.doesNotMatch(result, /id="app" class="mount"/);
  assert.throws(() => withBootSkeleton(app, 'admin" onload="alert(1)'), /Invalid boot skeleton surface/);
});

test('installer boot skeleton matches either quote style without building a dynamic regular expression', () => {
  const installer = "<html><head></head><body><div id='installer-root' data-shell='1'></div></body></html>";
  const result = withBootSkeleton(installer, 'installer', true);
  assert.match(result, /data-boot-surface="installer"/);
  assert.match(result, /<div id="installer-root"><\/div>/);
  assert.doesNotMatch(result, /id='installer-root' data-shell='1'/);
});
