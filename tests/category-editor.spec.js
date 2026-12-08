const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';

let server, origin;
const image = '/media/abcdefghijklmnop.webp';
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=','base64');
test.beforeAll(async () => {
  const app = express();
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use(publicScripts, publicStaticOnly);
  app.get(/^\/.*$/, sendPublicHtml('index.html'));
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  origin = 'http://127.0.0.1:' + server.address().port;
});
test.afterAll(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

for (const theme of ['light', 'dark']) test(`categories create and edit preserve translations and all three brand modes in ${theme}`, async ({ page }) => {
  await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
  const categories = [], requests = [];
  let rejectParent = false;
  await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted; path=/'; });
  await page.route('**/media/**', route => route.fulfill({ contentType: 'image/png', body: pixel }));
  await page.route('**/api/**', async route => {
    const request = route.request(), endpoint = new URL(request.url()).pathname;
    requests.push(endpoint);
    let data = { ok: true };
    if (endpoint === '/api/auth/me') data = { user: { id: 1, username: 'Admin', role: 'administrator', isPrimaryAdmin: true }, csrfToken: 'test' };
    else if (endpoint === '/api/config') data = { site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }], languages: ['en', 'es'], captcha: { enabled: false } };
    else if (endpoint === '/api/admin/categories' && request.method() === 'GET') data = { categories };
    else if (endpoint === '/api/admin/uploads') data = { url: image };
    else if (endpoint.startsWith('/api/admin/categories') && ['POST', 'PUT'].includes(request.method())) {
      if (rejectParent) return route.fulfill({ status: 400, json: { error: 'Invalid parent category.' } });
      const body = request.postDataJSON();
      const category = { id: 1, names: body.names, icon: body.icon, parent_id: body.parentId, is_open: body.isOpen };
      if (categories.length) categories[0] = category; else categories.push(category);
    }
    await route.fulfill({ json: data });
  });
  await page.goto(origin + '/admin/categories');
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  const editor = page.locator('.admin-inline-editor');
  const picker = page.locator('.tx-dialog');
  await expect(page.locator('#categoryRows')).toBeHidden();
  await expect(picker).toHaveCount(0);
  const checkParentLayout = async () => {
    await expect(editor.locator('.brand-fields')).toBeVisible();
    await expect(editor.locator('#categoryParent')).toBeVisible();
    const { brand, parent, expanded } = await editor.evaluate(element => {
      const bounds = selector => element.querySelector(selector).getBoundingClientRect().toJSON();
      return { brand: bounds('.brand-fields'), parent: bounds('#categoryParent'), expanded: bounds('.category-open-default') };
    });
    expect(parent.y).toBeGreaterThanOrEqual(brand.y + brand.height);
    expect(Math.abs(parent.x - brand.x)).toBeLessThan(2);
    expect(Math.abs(parent.width - brand.width)).toBeLessThan(2);
    expect(expanded.y).toBeGreaterThanOrEqual(parent.y + parent.height);
  };
  await checkParentLayout();
  await page.screenshot({ path: test.info().outputPath('category-editor.png') });
  await expect(editor.locator('.admin-inline-actions')).toContainText('Cancel');
  await expect(editor.locator('.admin-inline-actions')).toContainText('Create category');
  await page.locator('#newCategoryName').fill('Guide');
  await editor.locator('button[type=submit]').click();
  await expect(editor.locator('[role=alert]')).toContainText('every active language');
  await page.locator('#newCategoryLanguage').selectOption('es');
  await page.locator('#newCategoryName').fill('Guía');
  await page.locator('#newCategoryLanguage').selectOption('en');
  await expect(page.locator('#newCategoryName')).toHaveValue('Guide');
  await page.locator('#categoryBrandMode').selectOption('none');
  await expect(editor.locator('[data-brand-disabled]')).toBeDisabled();
  await expect(editor.locator('[data-brand-preview]')).toBeHidden();
  await editor.locator('button[type=submit]').click();
  await expect(editor).toBeHidden();
  expect(categories[0]).toMatchObject({ names: { en: 'Guide', es: 'Guía' }, icon: 'none' });

  await page.locator('.edit-category').click();
  await expect(page.locator('#categoryBrandMode')).toHaveValue('none');
  await checkParentLayout();
  await expect(page.locator('#categoryParent option[value="1"]')).toHaveCount(0);
  await page.locator('#newCategoryLanguage').selectOption('es');
  await expect(page.locator('#newCategoryName')).toHaveValue('Guía');
  await page.locator('#categoryBrandMode').selectOption('icon');
  await editor.locator('[data-brand-pick]').click();
  await expect(picker.getByRole('heading', { name: 'Choose icon', exact: true })).toBeVisible();
  await picker.locator('.dialog-cancel').click();
  await expect(page.locator('#newCategoryName')).toHaveValue('Guía');
  await editor.locator('[data-brand-pick]').click();
  await picker.locator('[data-icon-name="book"]').click();
  await expect(editor.getByRole('heading', { name: 'Edit category', exact: true })).toBeVisible();
  await expect(page.locator('#newCategoryName')).toHaveValue('Guía');
  await expect(editor.locator('[data-brand-preview] .fa-book')).toBeVisible();
  rejectParent = true;
  await editor.locator('button[type=submit]').click();
  await expect(editor.locator('[role=alert]')).toContainText('The request could not be completed.');
  rejectParent = false;
  await editor.locator('button[type=submit]').click();
  await expect(editor).toBeHidden();
  expect(categories[0].icon).toBe('fa-solid fa-book');

  await page.locator('.edit-category').click();
  await page.locator('#categoryBrandMode').selectOption('image');
  await editor.locator('[data-brand-file]').setInputFiles({ name: 'category.png', mimeType: 'image/png', buffer: pixel });
  await expect(editor.locator('[data-brand-preview] img')).toHaveAttribute('src', image);
  await editor.locator('button[type=submit]').click();
  await expect(editor).toBeHidden();
  expect(categories[0].icon).toBe(image);
  await expect(page.locator('.category-row img')).toHaveAttribute('src', image);
  await page.locator('.edit-category').click();
  await expect(page.locator('#categoryBrandMode')).toHaveValue('image');
  await expect(editor.locator('[data-brand-preview] img')).toHaveAttribute('src', image);
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(requests).not.toContain('/api/pages');
  expect(requests).not.toContain('/api/admin/pages');
});
