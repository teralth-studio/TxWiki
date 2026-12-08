const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { delaySweetAlertDidOpen } from './helpers/sweetalert.js';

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

test('Bootstrap Dialog keeps text inert, traps focus and settles async actions once', async ({ page }) => {
  await page.route('**/api/**', route => {
    const endpoint = new URL(route.request().url()).pathname;
    return route.fulfill({ json: endpoint === '/api/config' ? { site: { name: 'Wiki' }, languages: ['en'], spaces: [{ slug: 'main', name: 'Docs' }], captcha: { enabled: false } }
      : endpoint === '/api/auth/me' ? { user: { id: 1, role: 'administrator' }, csrfToken: 'test' }
      : { categories: [], pages: [], ok: true } });
  });
  await page.goto(origin + '/admin/categories');
  const trigger = page.locator('.category-add-button'); await trigger.focus();
  await page.evaluate(() => {
    window.dialogAttempts = 0;
    window.TxDialog.fire({
      title: '<img src=x onerror=window.dialogInjected=true>', text: '<script>unsafe text</script>',
      input: 'text', inputLabel: 'Required value', inputAttributes: { onclick: 'window.dialogInjected=true' },
      showCancelButton: true, inputValidator: value => value ? undefined : 'Required',
      preConfirm: async value => {
        window.dialogAttempts++;
        if (window.dialogAttempts === 1) throw new Error('Retry this action');
        await new Promise(resolve => { window.releaseDialogAction = resolve; }); return value;
      },
    }).then(result => { window.dialogResult = result; });
  });
  const dialog = page.locator('dialog.tx-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('img,script,[onclick]')).toHaveCount(0);
  await expect(dialog.locator('.dialog-title')).toHaveText('<img src=x onerror=window.dialogInjected=true>');
  await expect(page.locator('.swal2-popup')).toHaveCount(0);
  const input = dialog.getByLabel('Required value'); await expect(input).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await dialog.locator('.dialog-confirm').click(); await expect(dialog.locator('.dialog-validation')).toHaveText('Required');
  await input.fill('Value'); await dialog.locator('.dialog-confirm').click();
  await expect(dialog.locator('.dialog-validation')).toHaveText('Retry this action');
  await dialog.locator('.dialog-confirm').click(); await expect(dialog).toHaveAttribute('aria-busy', 'true');
  await expect(dialog.locator('.dialog-cancel')).toBeDisabled();
  await page.keyboard.press('Escape'); await expect(dialog).toBeVisible();
  await page.evaluate(() => window.releaseDialogAction());
  await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => window.dialogResult)).toEqual({ isConfirmed: true, isDenied: false, isDismissed: false, value: 'Value' });
  expect(await page.evaluate(() => window.dialogAttempts)).toBe(2);
  expect(await page.evaluate(() => window.dialogInjected)).toBeUndefined();
  await expect(page.locator('html')).not.toHaveClass(/dialog-open/);
  await page.evaluate(() => { window.TxDialog.fire({ title: 'Native close' }).then(result => { window.nativeCloseResult = result; }); });
  await expect(dialog).toBeVisible(); await dialog.evaluate(element => element.close());
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.nativeCloseResult.isDismissed)).toBe(true);
});

for (const resource of ['categories', 'spaces']) for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`${resource} inline forms and deletion dialogs cancel, retry and finish without blocking the page at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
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
    const popup = page.locator('.tx-dialog');
    const editor = page.locator('.admin-inline-editor');
    const submit = editor.getByRole('button', { name: resource === 'categories' ? /^(Create category|Save)$/ : 'Save' });
    const cancel = editor.getByRole('button', { name: 'Cancel', exact: true });
    await expect(add).toBeVisible();
    const listUrl = page.url();
    const name = page.locator(resource === 'categories' ? '#newCategoryName' : '#navigationTitle');
    const mode = page.locator(resource === 'categories' ? '#categoryBrandMode' : '#navigationBrandMode');
    const rows = page.locator(resource === 'categories' ? '.category-row' : '#spaceRows .navigation-row');
    const expectedRows = resource === 'categories' ? 1 : 2;
    const closed = async () => {
      await expect(page.locator('.tx-dialog')).toHaveCount(0);
      await expect(page.locator('html')).not.toHaveClass(/dialog-open/);
      await expect(editor).toHaveCount(0);
      await expect(add).toBeVisible();
      await expect(page).toHaveURL(listUrl);
    };
    const edit = () => rows.last().locator(resource === 'categories' ? '.edit-category' : '[data-edit]');
    const remove = () => rows.last().locator(resource === 'categories' ? '.remove-category' : '[data-delete]');
    await add.click();
    await expect(add).toBeHidden();
    await expect(popup).toHaveCount(0);
    await expect(page).toHaveURL(listUrl);
    if (resource === 'categories') {
      const toggle = editor.getByRole('switch', { name: 'Keep the subcategory expanded when opening the page', exact: true });
      await expect(toggle).toBeChecked();
      await expect(toggle).toHaveCSS('appearance', 'none');
      await expect(toggle).toHaveCSS('width', '36px');
      const aligned = await toggle.evaluate(input => {
        const label = input.closest('label'), box = input.getBoundingClientRect(), row = label.getBoundingClientRect();
        const text = [...label.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        const range = document.createRange(); range.selectNodeContents(text);
        return { gap: range.getBoundingClientRect().left - box.right, center: Math.abs(box.top + box.height / 2 - row.top - row.height / 2) };
      });
      expect(aligned.gap).toBeGreaterThanOrEqual(8); expect(aligned.center).toBeLessThan(2);
      await toggle.focus(); await toggle.press('Space'); await expect(toggle).not.toBeChecked();
      await toggle.press('Space'); await expect(toggle).toBeChecked();
      await page.screenshot({ path: test.info().outputPath('category-switch.png') });
    }
    await cancel.click();
    await closed(); expect(writes).toBe(0);
    await add.click();
    await name.fill('Guide');
    if (resource === 'spaces') await page.locator('#navigationRoute').fill('guide');
    await mode.selectOption('icon');
    await editor.locator('[data-brand-pick]').click();
    await expect(popup.getByRole('heading', { name: 'Choose icon', exact: true })).toBeVisible();
    await popup.locator('.dialog-cancel').click();
    await expect(name).toHaveValue('Guide');
    await cancel.click();
    await closed(); expect(writes).toBe(0);
    await add.click();
    await name.fill('Guide');
    if (resource === 'spaces') await page.locator('#navigationRoute').fill('guide');
    rejectNext = true;
    await submit.click();
    await expect(editor.getByRole('alert')).toBeVisible();
    await expect(cancel).toBeEnabled();
    await expect(submit).toBeEnabled();
    holdNext = true;
    await submit.click();
    await expect(editor.locator('form')).toHaveAttribute('aria-busy', 'true');
    await expect(cancel).toBeDisabled();
    await expect(submit).toBeDisabled();
    await expect.poll(() => typeof releaseWrite).toBe('function');
    releaseWrite();
    await closed();
    await expect(rows).toHaveCount(expectedRows);
    await expect(rows.last()).toContainText('Guide');
    await edit().click();
    await name.fill('Unsaved');
    await cancel.click();
    await closed(); await expect(rows.last()).toContainText('Guide');
    await edit().click();
    await name.fill('Updated guide');
    await submit.click();
    await closed(); await expect(rows.last()).toContainText('Updated guide');
    await remove().click();
    await popup.locator('.dialog-cancel').click();
    await closed(); await expect(rows).toHaveCount(expectedRows);
    await remove().click();
    rejectNext = true;
    await popup.locator('.dialog-confirm').click();
    await expect(popup.locator('.dialog-validation')).toBeVisible();
    await expect(popup.locator('.dialog-confirm')).toBeEnabled();
    await popup.locator('.dialog-confirm').click();
    await closed(); await expect(rows).toHaveCount(expectedRows - 1);
    await add.click(); await expect(name).toBeVisible();
    await cancel.click(); await closed();
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
