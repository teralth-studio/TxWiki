const test = require('node:test'),
  assert = require('node:assert/strict');
const { migratePages } = require('../../scripts/migrate-editor-html');
test('editor migration is non-destructive, preserves private notes and skips legacy syntax', () => {
  const original = [
      { id: 1, content: { en: '<p onclick="bad()">Public</p><aside data-internal="true">PRIVATE</aside>' } },
      { id: 2, content: { en: '[hint style="success"]Legacy[/hint]' } },
    ],
    before = JSON.stringify(original);
  const result = migratePages(original);
  assert.equal(JSON.stringify(original), before);
  assert.equal(result.report.changed, 1);
  assert.equal(result.report.legacySkipped, 1);
  assert.match(result.pages[0].content.en, /PRIVATE/);
  assert.doesNotMatch(result.pages[0].content.en, /onclick/);
  assert.equal(result.pages[1].content.en, original[1].content.en);
});
