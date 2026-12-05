const { test, expect } = require('@playwright/test');
const { startInstallerServer } = require('./helpers/installer-server.cjs');
const path = require('node:path');
const Sqlite = require('better-sqlite3');

test('installer completes a real SQLite installation and closes installed routes', async ({ page, request }) => {
  test.setTimeout(120000);
  const fixture = await startInstallerServer();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && /Content Security Policy|Refused to/.test(message.text())) errors.push(message.text()); });
  try {
    const redirect = await request.get(fixture.origin + '/not-installed', { maxRedirects: 0 });
    expect(redirect.status()).toBe(303); expect(redirect.headers().location).toBe('/installer');
    await page.goto(fixture.origin + '/installer');
    await expect(page.getByRole('heading', { name: 'TxWiki installer wizard', exact: true })).toBeVisible();
    for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Setup key (setup.key)', { exact: true }).fill(fixture.setupKey);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page).toHaveURL(/\/installer\/2$/);
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.getByRole('radio', { name: /SQLite/ }).check();
    await page.getByRole('button', { name: 'Test connection', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page).toHaveURL(/\/installer\/4$/);
    const smtp = page.getByRole('switch', { name: 'Enable SMTP', exact: true });
    if (await smtp.isChecked()) await smtp.uncheck();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Site name', { exact: true }).fill('Installed Wiki');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Username', { exact: true }).fill('installeradmin');
    await page.getByLabel('Email address', { exact: true }).fill('admin@example.test');
    await page.getByLabel('Initial password', { exact: true }).fill('Strong1!');
    await page.getByLabel('Confirm password', { exact: true }).fill('Strong1!');
    await page.getByRole('button', { name: 'Start installation', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open the site', exact: true })).toBeVisible({ timeout: 75000 });
    const db = new Sqlite(path.join(fixture.directory, 'data/teralth-wiki.sqlite'), { readonly: true });
    try {
      expect(db.prepare('SELECT username,must_change_password FROM users').all()).toEqual([{ username: 'installeradmin', must_change_password: 0 }]);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('dashboard_visitors','background_job_history')").all()).toHaveLength(2);
    } finally { db.close(); }
    await page.goto(fixture.origin + '/installer/1');
    await expect(page.getByRole('heading', { name: 'TxWiki is already installed' })).toBeVisible();
    const status = await request.get(fixture.origin + '/api/setup/status');
    expect((await status.json()).setupRequired).toBe(false);
    expect((await request.post(fixture.origin + '/api/setup/install', { data: {} })).status()).toBe(403);
    const auth = await (await request.get(fixture.origin + '/api/auth/me')).json();
    expect((await request.post(fixture.origin + '/api/setup/install', { data: {}, headers: { Origin: fixture.origin, 'X-CSRF-Token': auth.csrfToken } })).status()).toBe(404);
    expect(errors).toEqual([]);
  } catch (error) {
    throw new Error(error.message + '\nIsolated installer output:\n' + fixture.output());
  } finally { await fixture.close(); }
});

test('installer protects setup operations and preserves the source form after a failed import', async ({ page, request }) => {
  test.setTimeout(90000);
  const fixture = await startInstallerServer();
  try {
    const denied = await request.post(fixture.origin + '/api/setup/authorize', { data: {} });
    expect(denied.status()).toBe(403);
    for (const resource of ['/setup.key', '/installer/scripts/data-importer.js', '/installer/scripts/src/main.tsx', '/databases/schemas/schema.sql']) {
      const response = await request.get(fixture.origin + resource, { maxRedirects: 0 });
      expect([303, 404]).toContain(response.status());
    }
    await page.goto(fixture.origin + '/installer/6');
    await expect(page).toHaveURL(/\/installer$/);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByLabel('Setup key (setup.key)', { exact: true }).fill(fixture.setupKey);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const importer = page.getByRole('button', { name: 'Import', exact: true });
    await expect(importer).toBeDisabled();
    await page.getByLabel('MySQL host', { exact: true }).fill('127.0.0.1');
    await page.getByLabel('Port', { exact: true }).fill('1');
    await page.getByLabel('Database name', { exact: true }).fill('unreachable');
    await page.getByLabel('MySQL user', { exact: true }).fill('reader');
    await page.getByLabel('MySQL password', { exact: true }).fill('source-fixture-password');
    await expect(importer).toBeEnabled();
    await importer.click();
    await expect(page.getByLabel('MySQL host', { exact: true })).toHaveValue('127.0.0.1', { timeout: 15000 });
    await expect(page.getByLabel('MySQL password', { exact: true })).toHaveValue('source-fixture-password');
    await expect(page).toHaveURL(/\/installer\/2$/);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('source-fixture-password');
    const sqliteImport = await request.post(fixture.origin + '/api/setup/import', { headers: { Origin: fixture.origin, 'X-Setup-Key': fixture.setupKey }, data: { dbType: 'sqlite', dbSqliteFile: 'wiki.sqlite' } });
    expect(sqliteImport.status()).toBe(400);
    expect((await sqliteImport.json()).error).toContain('Only MySQL');
  } finally { await fixture.close(); }
});
