const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('the replacement router registers stable editor URLs and removes demo routes', () => {
  const routes = fs.readFileSync('custom/templates/default/src/routeTree.gen.ts', 'utf8');
  assert.match(routes, /\/admin\/pages\/edit\/\$id/);
  assert.match(routes, /\/admin\/pages\/new/);
  assert.doesNotMatch(routes, /\/demo|\/admin\/catalog/);
  const screen = fs.readFileSync('custom/panel_templates/default/components/page-form.tsx', 'utf8');
  assert.match(screen, /String\(row.id\) === id/);
  assert.match(screen, /invalidSpace/);
  assert.doesNotMatch(screen, /\?\.slug \|\| id/);
});
