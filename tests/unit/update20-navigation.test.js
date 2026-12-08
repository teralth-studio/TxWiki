const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeHeaderLink, normalizeHeaderLinks } = require('../../scripts/header-links');
const { createSpaceHome } = require('../../scripts/space-management');

test('navigation pages expose a stable route and sanitize translated content', () => {
  const id = 'e09993b9-33c9-4a3b-a4a9-d06770e63d4a';
  const page = normalizeHeaderLink({
    type: 'page',
    titles: { en: 'About', es: 'Acerca de' },
    content: { en: '<h2>About us</h2><p data-internal="true">Internal note</p>' },
  }, ['en', 'es']);
  assert.match(page.content.en, /<h2>About us<\/h2>/);
  assert.doesNotMatch(page.content.en, /Internal note/);
  const [publicPage] = normalizeHeaderLinks([{ ...page, id }], ['en'], { metadataOnly: true });
  assert.equal(publicPage.url, '/navigation/' + id);
  assert.deepEqual(publicPage.titles, { en: 'About' });
  assert.deepEqual(publicPage.content, {});
});

test('space home creation publishes the escaped welcome content and selects it', async () => {
  const calls = [];
  await createSpaceHome({ query: async (...args) => { calls.push(args); } }, 'guides', '<Guides>');
  assert.match(calls[0][0], /'published'/);
  assert.match(JSON.parse(calls[0][1][2]).en, /Welcome to "&lt;Guides&gt;"/);
  assert.match(calls[1][0], /home_page_slug='home'/);
  assert.deepEqual(calls[1][1], ['guides']);
});
