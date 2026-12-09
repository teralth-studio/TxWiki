const assert = require('node:assert/strict');
const { test } = require('node:test');
const { prepareThemeReferenceHtml } = require('../../scripts/theme-source-package');

test('theme source references are parsed to remove executable elements and rewrite local styles', () => {
  const source = [
    '<!doctype html>',
    '<html><head>',
    '<script src="/app.js"></script>',
    '<script>globalThis.compromised = true;</script>',
    '<link rel="modulepreload" href="/app.js">',
    '<link rel="stylesheet" href="/wiki-assets/main-A1b2.css">',
    '</head><body><main>Theme reference</main></body></html>',
  ].join('');

  const result = prepareThemeReferenceHtml(source);

  assert.match(result, /<!doctype html>/i);
  assert.doesNotMatch(result, /<script\b/i);
  assert.doesNotMatch(result, /rel="modulepreload"/i);
  assert.match(result, /href="styles\.css"/i);
  assert.match(result, /<main>Theme reference<\/main>/i);
});
