'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { languageMutationPermission } = require('../../scripts/authorization/language-catalog');

const priorCatalog = [
  { code: 'en', name: 'English', enabled: true },
  { code: 'es', name: 'Spanish', enabled: true },
  { code: 'fr', name: 'French', enabled: true },
];

test('adding a language cannot reuse a previous code while that code remains', () => {
  const languages = [
    { code: 'en', name: 'English', enabled: true },
    { code: 'es', name: 'Spanish', enabled: true },
    { code: 'fr', name: 'French', enabled: true },
    { code: 'pt', name: 'Portuguese', enabled: true, previousCode: 'fr' },
  ];

  assert.equal(languageMutationPermission(languages[3], languages, priorCatalog), 'invalid');
});

test('renaming a removed language requires edit permission', () => {
  const languages = [
    { code: 'en', name: 'English', enabled: true },
    { code: 'es', name: 'Spanish', enabled: true },
    { code: 'pt', name: 'Portuguese', enabled: true, previousCode: 'fr' },
  ];

  assert.equal(languageMutationPermission(languages[2], languages, priorCatalog), 'edit');
});

test('unchanged entries need no mutation permission and changed entries require edit', () => {
  const unchanged = { code: 'fr', name: 'French', enabled: true };
  const changed = { code: 'fr', name: 'Français', enabled: true };

  assert.equal(languageMutationPermission(unchanged, [unchanged], priorCatalog), null);
  assert.equal(languageMutationPermission(changed, [changed], priorCatalog), 'edit');
});

test('migrating an existing entry while the previous code remains is invalid', () => {
  const item = { code: 'es', name: 'Spanish', enabled: true, previousCode: 'fr' };
  const languages = [
    { code: 'en', name: 'English', enabled: true },
    item,
    { code: 'fr', name: 'French', enabled: true },
  ];

  assert.equal(languageMutationPermission(item, languages, priorCatalog), 'invalid');
});

test('migrating an existing entry after removing the previous code requires edit permission', () => {
  const item = { code: 'es', name: 'Spanish', enabled: true, previousCode: 'fr' };
  const languages = [
    { code: 'en', name: 'English', enabled: true },
    item,
  ];

  assert.equal(languageMutationPermission(item, languages, priorCatalog), 'edit');
});
