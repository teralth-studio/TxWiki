const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../../scripts/public-scripts');
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';

let server;
let origin;

test.beforeAll(async () => {
  const app = express();
  app.get(/^\/(?:login|register|reset)(?:\/.*)?$/, sendPublicHtml('index.html'));
  app.use(publicScripts, publicStaticOnly);
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
});

test.beforeEach(async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki', logo: '/assets/favicon.svg' },
    spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en', 'es'],
    languageCatalog: [{ code: 'en', name: 'English' }, { code: 'es', name: 'Español' }],
    registrationEnabled: true,
    captcha: { enabled: false },
  } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    user: null,
    csrfToken: 'mobile-test-token',
  } }));
  await page.route('**/api/auth/connections', route => route.fulfill({ json: { connections: [] } }));
});

test('mobile sign-in fits the viewport and supports touch controls', async ({ page }) => {
  await page.goto(`${origin}/login`);

  await expect(page.locator('#authPanel')).toContainText('Sign in');
  await expect(page.locator('#loginId')).toBeVisible();
  await expect(page.locator('#loginPass')).toBeVisible();

  const layout = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
    card: document.querySelector('#authPanel .bg-base-100').getBoundingClientRect().toJSON(),
  }));
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.card.left).toBeGreaterThanOrEqual(0);
  expect(layout.card.right).toBeLessThanOrEqual(layout.viewportWidth);

  await page.locator('#loginId').tap();
  await page.locator('#loginId').fill('mobile@example.test');
  await page.locator('#loginPass').fill('Test-password-123');
  await page.getByRole('button', { name: 'Show password' }).tap();
  await expect(page.locator('#loginPass')).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
});
