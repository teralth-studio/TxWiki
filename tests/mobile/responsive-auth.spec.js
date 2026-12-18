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
  await page.addInitScript(() => localStorage.setItem('txwiki.lang', 'en'));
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
  const scripts = [];
  page.on('request', request => { if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname); });
  let unblock;
  const pending = new Promise(resolve => { unblock = resolve; });
  await page.route('**/api/auth/me', async route => {
    await pending;
    await route.fulfill({ json: { user: null, csrfToken: 'mobile-test-token' } });
  });
  try {
    await page.goto(`${origin}/login`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('status').first()).toBeVisible();
  } finally { unblock(); }
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Sign in | Teralth Wiki');
  expect(scripts.some(path => /^\/wiki-assets\/index-[\w-]+\.js$/.test(path))).toBe(true);
  expect(scripts.some(path => /legacy-shell|legacy-app|account-auth/.test(path))).toBe(false);
  const email = page.getByRole('textbox', { name: 'Email or username' });
  await email.fill('reader@example.test');
  await page.getByRole('button', { name: 'Continue' }).tap();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Switch to .* theme/ }).tap();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

test('sign-in uses the Turnstile load callback and submits the verified token', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en'], captcha: { enabled: true, provider: 'turnstile', variant: 'managed', siteKey: 'test-site-key' },
  } }));
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?*', route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('render')).toBe('explicit');
    expect(params.get('onload')).toBeTruthy();
    return route.fulfill({ contentType: 'application/javascript', body: `
      window.turnstile = {
        ready() { throw new Error('Turnstile ready() must not be used with the async script'); },
        render(slot, options) {
          if (options.sitekey !== 'test-site-key') throw new Error('Unexpected site key');
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Verify challenge';
          button.onclick = () => options.callback('verified-test-token');
          slot.append(button);
          return 'test-widget';
        },
        reset() {}, remove() {}
      };
      setTimeout(() => window[${JSON.stringify(params.get('onload'))}](), 0);
    ` });
  });
  await page.route('**/api/auth/login', route => route.fulfill({ status: 401, json: { error: 'Test login rejected' } }));
  await page.goto(`${origin}/login`);
  await page.getByRole('textbox', { name: 'Email or username' }).fill('reader@example.test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Password', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Verify challenge', exact: true }).click();
  const login = page.waitForRequest(request => request.url().endsWith('/api/auth/login') && request.method() === 'POST');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  expect((await login).postDataJSON()).toMatchObject({ captchaToken: 'verified-test-token' });
  expect(errors).toEqual([]);
});
