const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('admin URLs use stable page IDs and reject unknown detail paths and spaces', () => {
  const source = fs.readFileSync(require('../../scripts/project-layout').publicFile('legacy-app.js'), 'utf8');
  const context = {
    state: { space: 'main', config: { spaces: [{ slug: 'main' }, { slug: 'guide' }] } },
    location: new URL('https://wiki.test/admin'), URL, URLSearchParams,
    history: { replaceState() {} },
  };
  const start = source.indexOf('const pathParts ='), end = source.indexOf('\nasync function api(', start);
  vm.runInNewContext(source.slice(start, end), context);
  assert.equal(context.adminUrl(), '/admin');
  assert.equal(context.adminUrl('pages', 'guide', { action: 'edit', id: 42 }), '/admin/pages/edit/42?space=guide');
  assert.equal(context.adminUrl('pages', 'main', { action: 'new' }), '/admin/pages/new?space=main');
  for (const [url, expected] of [
    ['/admin', { tab: 'dashboard' }], ['/admin/dashboard', { tab: 'dashboard' }],
    ['/admin/pages/new?space=guide', { tab: 'pages', action: 'new', space: 'guide' }],
    ['/admin/pages/edit/42?space=guide', { tab: 'pages', action: 'edit', id: '42', space: 'guide' }],
    ['/admin/pages/edit/not-a-number', { tab: null }], ['/admin/pages/edit/1/extra', { tab: null }],
    ['/admin/unknown', { tab: null }], ['/admin/pages/new?space=unknown', { invalid: true }],
    ['/admin/pages/edit/%3Cscript%3E', { tab: null }], ['/admin/pages/edit/0', { tab: null }],
  ]) {
    context.location = new URL(url, 'https://wiki.test');
    const result = context.route();
    for (const [key, value] of Object.entries(expected)) assert.equal(Object.hasOwn(result, key) ? result[key] : result.editor?.[key], value, url + ' ' + key);
  }
});
