const test = require('node:test'),
  fs = require('node:fs'),
  vm = require('node:vm');
test('native Help keyboard reference has a local fallback for the wiki dictionary', () => {
  require('node:assert/strict').match(
    fs.readFileSync(require("../../scripts/project-layout").publicFile("vendor/tinymce/8.11.0/plugins/help/js/i18n/keynav/wiki.js"), 'utf8'),
    /tinymce\.html-i18n\.help-keynav\.wiki/,
  );
});
for (const file of [
  ...fs
    .readdirSync(require("../../scripts/project-layout").publicFile("wiki-editor/plugins"))
    .filter((file) => file.endsWith('.js'))
    .map((file) => 'public/wiki-editor/plugins/' + file),
  'public/wiki-blocks-extra.js',
  'public/wiki-editor.js',
])
  test(
    'editor module parses: ' + file,
    () => new vm.Script(fs.readFileSync(require('../../scripts/project-layout').publicFile(file.slice(7)), 'utf8'), { filename: file }),
  );
test('every configured editor plugin is registered by the shipped bundle', () => {
  const assert = require('node:assert/strict'),
    context = { window: {} };
  vm.runInNewContext(fs.readFileSync(require("../../scripts/project-layout").publicFile("wiki-editor-config.js"), 'utf8'), context);
  vm.runInNewContext(fs.readFileSync(require("../../scripts/project-layout").publicFile("vendor/wiki/plugins.min.js"), 'utf8'), context);
  for (const name of context.window.TxWikiEditorConfig.customPlugins)
    assert.equal(typeof context.window.TxWikiEditorPlugins[name], 'function', name);
});
