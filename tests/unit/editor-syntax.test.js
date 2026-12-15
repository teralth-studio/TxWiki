const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { test } = require('node:test');

const root = path.join(__dirname, '..', '..');
const editorFiles = [
  'custom/templates/default/src/components/editor/bio-editor.tsx',
  'custom/templates/default/src/components/blocks/article-content.tsx',
  'custom/panel_templates/default/components/editor.tsx',
];

for (const relative of editorFiles) {
  test('current editor source parses: ' + relative, () => {
    const file = path.join(root, relative);
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    assert.deepEqual(source.parseDiagnostics.map(diagnostic => diagnostic.messageText), []);
  });
}

test('built editor entry uses fingerprinted public assets', () => {
  const { publicFile } = require('../../scripts/project-layout');
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  assert.match(html, /src="\/wiki-assets\/index-[\w-]+\.js"/);
  assert.doesNotMatch(html, /legacy-app\.js|wiki-editor\.js|wiki-blocks-extra\.js/);
});
