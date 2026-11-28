import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { delaySweetAlertDidOpen } from './helpers/sweetalert.js';

let server, origin;
test.beforeAll(async () => {
  const app = express();
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.get(/^\/.*$/, (req, res) => res.sendFile(path.join(process.cwd(), 'public/index.html')));
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

for (const resource of ['categories', 'spaces']) for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`${resource} dialogs cancel, retry and finish without blocking the page at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => {
      localStorage.setItem('wiki-theme', theme);
      document.cookie = 'teralth_cookie_consent=accepted; path=/';
    }, theme);
    await delaySweetAlertDidOpen(page);
    const errors = [], categories = [], spaces = [{ slug: 'main', name: 'Documentation', titles: { en: 'Documentation' }, icon: 'none' }];
    page.on('pageerror', error => errors.push(error.message));
    let writes = 0, rejectNext = false, holdNext = false, releaseWrite;
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname, method = request.method();
      let data = { ok: true };
      if (endpoint === '/api/auth/me') data = { user: { id: 1, username: 'Admin', role: 'administrator', isPrimaryAdmin: true }, csrfToken: 'test' };
      else if (endpoint === '/api/config') data = { site: { name: 'Wiki' }, spaces, languages: ['en'], captcha: { enabled: false }, headerLinks: [] };
      else if (endpoint === '/api/admin/categories' && method === 'GET') data = { categories };
      else if (endpoint.startsWith(`/api/admin/${resource}`) && method !== 'GET') {
        writes++;
        if (rejectNext) { rejectNext = false; return route.fulfill({ status: 400, json: { error: 'The request could not be completed.' } }); }
        if (holdNext) { holdNext = false; await new Promise(resolve => { releaseWrite = resolve; }); }
        if (resource === 'categories') {
          if (method === 'DELETE') categories.splice(0);
          else { const body = request.postDataJSON(); categories.splice(0, categories.length, { id: 1, names: body.names, icon: body.icon, parent_id: body.parentId, is_open: body.isOpen }); }
        } else {
          if (method === 'DELETE') spaces.splice(1);
          else { const body = request.postDataJSON(), item = { ...body, name: body.titles.en }; if (method === 'POST') spaces.push(item); else spaces[1] = item; }
        }
      }
      await route.fulfill({ json: data });
    });
    await page.goto(`${origin}/admin/${resource}`);
    const add = page.getByRole('button', { name: resource === 'categories' ? 'Add category' : 'Add space', exact: true });
    const popup = page.locator('.swal2-popup');
    const name = page.locator(resource === 'categories' ? '#newCategoryName' : '#navigationTitle');
    const mode = page.locator(resource === 'categories' ? '#categoryBrandMode' : '#navigationBrandMode');
    const rows = page.locator(resource === 'categories' ? '.category-row' : '#spaceRows .navigation-row');
    const expectedRows = resource === 'categories' ? 1 : 2;
    const closed = async () => {
      await expect(page.locator('.swal2-container')).toHaveCount(0);
      await expect(page.locator('body')).not.toHaveClass(/swal2-shown/);
      await expect(add).toBeEnabled();
    };
    const edit = () => rows.last().locator(resource === 'categories' ? '.edit-category' : '[data-edit]');
    const remove = () => rows.last().locator(resource === 'categories' ? '.remove-category' : '[data-delete]');
    await add.click();
    await popup.locator('.swal2-cancel').click();
    await closed(); expect(writes).toBe(0);
    await add.click();
    await name.fill('Guide');
    if (resource === 'spaces') await page.locator('#navigationRoute').fill('guide');
    await mode.selectOption('icon');
    await popup.locator('[data-brand-pick]').click();
    await expect(popup.getByRole('heading', { name: 'Choose icon', exact: true })).toBeVisible();
    await popup.locator('.swal2-cancel').click();
    await expect(name).toHaveValue('Guide');
    await popup.locator('.swal2-cancel').click();
    await closed(); expect(writes).toBe(0);
    await add.click();
    await name.fill('Guide');
    if (resource === 'spaces') await page.locator('#navigationRoute').fill('guide');
    rejectNext = true;
    await popup.locator('.swal2-confirm').click();
    await expect(popup.locator('.swal2-validation-message')).toBeVisible();
    await expect(popup.locator('.swal2-cancel')).toBeEnabled();
    await expect(popup.locator('.swal2-confirm')).toBeEnabled();
    holdNext = true;
    await popup.locator('.swal2-confirm').click();
    await expect(popup.locator('.swal2-loader')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popup).toBeVisible();
    await expect.poll(() => typeof releaseWrite).toBe('function');
    releaseWrite();
    await closed();
    await expect(rows).toHaveCount(expectedRows);
    await expect(rows.last()).toContainText('Guide');
    await edit().click();
    await name.fill('Unsaved');
    await page.keyboard.press('Escape');
    await closed(); await expect(rows.last()).toContainText('Guide');
    await edit().click();
    await name.fill('Updated guide');
    await popup.locator('.swal2-confirm').click();
    await closed(); await expect(rows.last()).toContainText('Updated guide');
    await remove().click();
    await popup.locator('.swal2-cancel').click();
    await closed(); await expect(rows).toHaveCount(expectedRows);
    await remove().click();
    rejectNext = true;
    await popup.locator('.swal2-confirm').click();
    await expect(popup.locator('.swal2-validation-message')).toBeVisible();
    await expect(popup.locator('.swal2-confirm')).toBeEnabled();
    await popup.locator('.swal2-confirm').click();
    await closed(); await expect(rows).toHaveCount(expectedRows - 1);
    await add.click(); await expect(name).toBeVisible();
    await popup.locator('.swal2-cancel').click(); await closed();
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
