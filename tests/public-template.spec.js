import { test, expect } from '@playwright/test';
import express from 'express';
import { publicScripts, publicStaticOnly, sendPublicHtml } from '../scripts/public-scripts.js';
import { startPasskeyServer } from './helpers/passkey-server.cjs';

let server, origin;
test.beforeAll(async () => {
  const app = express();
  app.use(publicScripts, publicStaticOnly);
  app.get('/{*path}', sendPublicHtml('index.html'));
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
});

test('the new wiki reads real response shapes and submits search and reactions', async ({ page }) => {
  const assetErrors = [];
  page.on('response', response => {
    if (response.url().includes('/wiki-assets/') && response.status() >= 400) assetErrors.push(response.url());
  });
  const article = { id: 7, slug: 'guide', titles: { en: 'Project guide' }, tags: ['API'] };
  const picked = [];
  await page.route('**/api/**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/config') return route.fulfill({ json: { site: { name: 'Project docs' }, spaces: [{ slug: 'main', name: 'Docs' }], languages: ['en', 'es'] } });
    if (path === '/api/auth/me') return route.fulfill({ json: { user: null, csrfToken: 'fixture-csrf' } });
    if (path === '/api/pages') return route.fulfill({ json: {
      homePageSlug: 'guide', pages: [article], categories: [], reactions: [],
      page: { ...article, content: { en: '<p>Live article</p><h2>Installation</h2><details><summary>More</summary>This stays in the document</details>' } },
    } });
    if (path === '/api/search') {
      expect(request.headers()['x-wiki-space']).toBe('main');
      return route.fulfill({ json: { results: [{ slug: 'guide', title: 'Project guide', excerpt: 'Live article' }], tags: ['API'] } });
    }
    if (path === '/api/pages/7/reactions') {
      expect(request.headers()['x-csrf-token']).toBe('fixture-csrf');
      picked.push(request.postDataJSON().mood);
      return route.fulfill({ json: { reactions: [{ mood: 'happy', count: 1 }], myReaction: 'happy' } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto(origin);
  await expect(page.getByRole('heading', { name: 'Project guide' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Installation' })).toBeVisible();
  await page.getByRole('button', { name: /^This was helpful:/ }).click();
  await expect.poll(() => picked).toEqual(['happy']);
  const feedback = page.getByRole('region', { name: 'Was this page helpful?' });
  await expect(page.getByRole('region', {name:/Notifications/}).getByText("Thanks, we've recorded your feedback.", {exact:true})).toBeVisible();
  await expect(feedback.getByText("Thanks, we've recorded your feedback.")).toHaveCount(0);
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog').getByRole('combobox');
  await search.fill('guide');
  await expect(page.getByRole('option')).toContainText('Project guide');
  expect(assetErrors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('password sign-in establishes the server-side pending second factor', async ({ page }) => {
  const fixture = await startPasskeyServer();
  try {
    await page.goto(fixture.origin + '/login');
    await page.getByRole('textbox', { name: /email or username/i }).fill(fixture.usernames[1]);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Password', { exact: true }).fill(fixture.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/two-factor$/);
    const result = await page.request.get(fixture.origin + '/fixture/state');
    expect(await result.json()).toMatchObject({ user: null, pendingTwoFactor: true });
  } finally { await fixture.close(); }
});

test('uses an installed external theme from the server and keeps the built-in default local', async ({ page }) => {
  let active = 'default';
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Project docs' }, spaces: [{ slug: 'main', name: 'Docs' }], languages: ['en'],
    theme: { slug: active, version: '2', stylesheet: `/theme-assets/${active}/theme.css`, values: { 'primary-color': '#123456' } },
  } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: null } }));
  await page.route(/\/api\/pages\?view=(page|navigation)$/, route => {
    const view = new URL(route.request().url()).searchParams.get('view');
    return route.fulfill({ json: view === 'page'
      ? { page: null, homePageSlug: null }
      : { pages: [], categories: [], homePageSlug: null } });
  });
  await page.route('**/theme-assets/**', route => route.fulfill({
    contentType: 'text/css', body: 'body { --external-theme-color: var(--theme-setting-primary-color); }',
  }));
  await page.goto(origin);
  await expect(page.getByRole('main').getByText('This space has no pages yet.', { exact: true })).toBeVisible();
  await expect(page.locator('link[href^="/theme-assets/"]')).toHaveCount(0);
  active = 'operator';
  await page.reload();
  await expect(page.locator('link[href="/theme-assets/operator/theme.css"]')).toHaveCount(1);
  await expect.poll(() => page.locator('body').evaluate(body =>
    getComputedStyle(body).getPropertyValue('--external-theme-color').trim()
  )).toBe('#123456');
});

test('shows the default support card before configuration and respects the saved switch', async ({ page }) => {
  let support;
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Project docs', supportUrl: 'help@example.test', ...(support ? { support } : {}) },
    spaces: [{ slug: 'main', name: 'Docs' }], languages: ['en'],
  } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: null } }));
  await page.route(/\/api\/pages\?view=(page|navigation)$/, route => {
    const view = new URL(route.request().url()).searchParams.get('view');
    return route.fulfill({ json: view === 'page'
      ? { page: null, homePageSlug: null }
      : { pages: [], categories: [], homePageSlug: null } });
  });
  await page.goto(origin);
  const card = page.getByRole('region', { name: 'Need help?' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', 'mailto:help@example.test');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog').getByRole('region', { name: 'Need help?' })).toBeVisible();

  support = { enabled: false };
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(page.getByRole('main').getByText('This space has no pages yet.', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
});
