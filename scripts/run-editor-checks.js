'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const mode = process.argv[2] || 'editor';
const extra = process.argv.slice(3);
function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
function unit() {
  run(['--test', ...fs.readdirSync(path.join(root, 'tests/unit')).filter(name => name.endsWith('.test.js')).map(name => 'tests/unit/' + name)]);
}
const playwright = require.resolve('@playwright/test/cli');
const groups = {
  editor: ['tests/e2e', 'tests/security'],
  functional: ['tests/e2e/tinymce-base.spec.ts', 'tests/e2e/tinymce-blocks.spec.ts', 'tests/e2e/tinymce-additions.spec.ts', 'tests/e2e/editor-recovery.spec.ts', 'tests/e2e/editor-navigation.spec.ts'],
  security: ['tests/security'],
  a11y: ['tests/e2e/editor-accessibility.spec.ts'],
  visual: ['tests/e2e/editor-visual.spec.ts', 'tests/e2e/editor-gallery-visual.spec.ts'],
};
if (mode === 'unit') unit();
else if (mode === 'all') {
  run(['scripts/build-assets.js']);
  unit();
  run([playwright, 'test', ...extra]);
} else if (groups[mode]) run([playwright, 'test', ...groups[mode], ...extra]);
else if (/^(xss|authz|internal-notes|csp|iframe|ssrf|importers|uploads|storage)$/.test(mode)) run([playwright, 'test', 'tests/security/' + mode + '.spec.ts', ...extra]);
else {
  console.error('Unknown check group: ' + mode);
  process.exitCode = 1;
}
