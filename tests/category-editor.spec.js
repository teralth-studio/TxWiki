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
  await page.addInitScript(theme => localStorage.setItem('txwiki.theme', theme), theme);
  const categories = [], requests = [];
  let rejectParent = false;
  await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted; path=/'; localStorage.setItem('txwiki.admin.lang', 'en'); });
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
  const brand = page.getByRole('combobox', { name: 'Branding type', exact: true });
  const parent = page.getByRole('combobox', { name: 'Parent category', exact: true });
  const language = page.getByRole('combobox', { name: 'Language', exact: true });
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  const save = page.getByRole('button', { name: 'Save changes', exact: true });
  const edit = page.getByRole('row').filter({hasText:'Guide'}).getByRole('button', {name:'Edit', exact:true});
  const checkParentLayout = async () => {
    await expect(parent).toBeVisible();
    const [brandBox, parentBox] = await Promise.all([brand.boundingBox(), parent.boundingBox()]);
    expect(parentBox.y).toBeGreaterThanOrEqual(brandBox.y + brandBox.height);
  };
  await checkParentLayout();
  await expect(page.getByRole('table')).toHaveCount(0);
  await save.click();
  await expect(page.getByRole('alert')).toContainText('This field is required.');
  await name.fill('Guide');
  await language.selectOption('es');
  await name.fill('Guía');
  await language.selectOption('en');
  await expect(name).toHaveValue('Guide');
  await brand.selectOption('Sin marca');
  await save.click();
  await expect(edit).toBeVisible();
  expect(categories[0]).toMatchObject({ names: { en: 'Guide', es: 'Guía' }, icon: 'none' });

  await edit.click();
  await checkParentLayout();
  await expect(parent.locator('option[value="1"]')).toHaveCount(0);
  await language.selectOption('es');
  await expect(name).toHaveValue('Guía');
  await brand.selectOption('Icono Font Awesome');
  const icon = page.getByRole('textbox', { name:'Icon', exact:true });
  await icon.fill('fa-solid fa-book');
  rejectParent = true;
  await save.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(icon).toHaveValue('fa-solid fa-book');
  rejectParent = false;
  await save.click();
  await expect(edit).toBeVisible();
  expect(categories[0].icon).toBe('fa-solid fa-book');

  await edit.click();
  await brand.selectOption('Imagen');
  await page.locator('input[type=file]').setInputFiles({ name:'category.png', mimeType:'image/png', buffer:pixel });
  await expect(page.locator('img[src="' + image + '"]')).toBeVisible();
  await save.click();
  await expect(edit).toBeVisible();
  expect(categories[0].icon).toBe(image);
  await edit.click();
  await expect(brand).toHaveValue('Imagen');
  await expect(page.locator('img[src="' + image + '"]')).toBeVisible();
  await page.getByRole('button', { name:'Cancel', exact:true }).click();
  await expect(edit).toBeVisible();
  expect(requests).not.toContain('/api/pages');
  expect(requests).not.toContain('/api/admin/pages');
});
