const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';

let server, origin;
test.beforeAll(async () => {
  const app = express();
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use(publicScripts, publicStaticOnly);
  app.get(/^\/.*$/, sendPublicHtml('index.html'));
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

test('the job detail dialog reads text, traps focus and closes from the keyboard', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  await page.route('**/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname;
    if (endpoint === '/api/config') return route.fulfill({ json: { site: { name: 'Wiki' }, languages: ['en'], spaces: [{ slug: 'main', name: 'Docs' }] } });
    if (endpoint === '/api/auth/me') return route.fulfill({ json: { user: { id: 1, username: 'Admin', role: 'administrator' }, csrfToken: 'test' } });
    return route.fulfill({ json: { page: 1, total: 1, totalPages: 1, jobs: [
      { id: 4, status: 'error', category: 'mail', action: 'Review <draft> & retry', createdAt: '2026-12-15T12:00:00Z', attempts: 1, errorCode: 'Delivery error' },
    ] } });
  });
  await page.goto(origin + '/admin/jobs');
  const trigger = page.getByRole('row', { name: /Review/ }).getByRole('button');
  const dialog = page.getByRole('dialog');
  await trigger.click();
  await expect(dialog.getByText('Review <draft> & retry', { exact: true })).toBeVisible();
  await expect(dialog.locator('draft')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: /^Close$/ }).first().click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

for (const resource of ['categories', 'spaces']) for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`${resource} inline forms and deletion dialogs cancel, retry and finish without blocking the page at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(theme => {
      localStorage.setItem('txwiki.theme', theme);
      localStorage.setItem('txwiki.admin.lang', 'en');
      document.cookie = 'teralth_cookie_consent=accepted; path=/';
    }, theme);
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
    const name = page.getByRole('textbox', { name: resource === 'categories' ? 'Name' : 'Title', exact: true });
    const slug = page.getByRole('textbox', { name: /^Slug/ });
    const editor = page.locator('.admin-section').filter({ has: name });
    const submit = editor.getByRole('button', { name: 'Save changes', exact: true });
    const cancel = editor.getByRole('button', { name: 'Cancel', exact: true });
    const dialog = page.getByRole('alertdialog');
    const listUrl = page.url();
    const row = title => page.getByRole('row', { name: new RegExp(title) });
    const closed = async () => {
      await expect(dialog).toHaveCount(0);
      await expect(editor).toHaveCount(0);
      await expect(add).toBeVisible();
      await expect(page).toHaveURL(listUrl);
    };
    const enterGuide = async () => {
      await add.click();
      await name.fill('Guide');
      if (resource === 'spaces') await slug.fill('guide');
    };
    await add.click();
    await expect(add).toBeHidden();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(listUrl);
    if (resource === 'categories') {
      const toggle = editor.getByRole('switch', { name: 'Keep the subcategory expanded when entering the page', exact: true });
      await expect(toggle).toBeChecked();
      const aligned = await toggle.evaluate(button => {
        const bounds = button.getBoundingClientRect();
        const label = button.closest('label').querySelector(':scope > span').getBoundingClientRect();
        return { gap: label.left - bounds.right, center: Math.abs(bounds.top + bounds.height / 2 - label.top - label.height / 2) };
      });
      expect(aligned.gap).toBeGreaterThanOrEqual(8);
      expect(aligned.center).toBeLessThan(2);
      await toggle.press('Space');
      await expect(toggle).not.toBeChecked();
      await toggle.press('Space');
      await expect(toggle).toBeChecked();
    }
    await cancel.click();
    await closed();
    expect(writes).toBe(0);

    await enterGuide();
    await editor.getByRole('combobox', { name: 'Branding type' }).selectOption({ label: 'Font Awesome icon' });
    await editor.getByRole('textbox', { name: 'Icon', exact: true }).fill('fa-solid fa-book');
    await expect(name).toHaveValue('Guide');
    rejectNext = true;
    await submit.click();
    await expect(page.getByRole('alert')).toHaveText('The request could not be completed.');
    await expect(cancel).toBeEnabled();
    await expect(name).toHaveValue('Guide');
    holdNext = true;
    await submit.click();
    await expect(cancel).toBeDisabled();
    await expect(submit).toBeDisabled();
    await expect.poll(() => typeof releaseWrite).toBe('function');
    releaseWrite();
    await closed();
    await expect(row('Guide')).toBeVisible();

    await row('Guide').getByRole('button', { name: 'Edit', exact: true }).click();
    await name.fill('Unsaved');
    await cancel.click();
    await closed();
    await expect(row('Guide')).toBeVisible();
    await row('Guide').getByRole('button', { name: 'Edit', exact: true }).click();
    await name.fill('Updated guide');
    await submit.click();
    await closed();
    await expect(row('Updated guide')).toBeVisible();
    const remove = row('Updated guide').getByRole('button', { name: 'Delete', exact: true });
    await remove.click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await closed();
    await expect(row('Updated guide')).toBeVisible();
    await remove.click();
    rejectNext = true;
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('The request could not be completed.');
    await expect(row('Updated guide')).toBeVisible();
    await remove.click();
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await closed();
    await expect(row('Updated guide')).toHaveCount(0);
    await add.click();
    await expect(name).toBeVisible();
    await cancel.click();
    await closed();
    expect(writes).toBe(5);
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
