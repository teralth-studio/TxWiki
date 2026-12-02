import {clickEditorTool} from './helpers/editor-tools';
import { registerEditorRuntime } from './helpers/editor-runtime.js';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'path';
import { delaySweetAlertDidOpen } from './helpers/sweetalert.js';
import { sanitizePagePreview } from './helpers/page-policy.js';

let server;
let origin;
const pageData = {
  id: 1, slug: 'home', titles: { en: 'Home' },
  content: { en: '<h1>Home</h1><h2>Getting started</h2><p>Documentation.</p>' },
};
const authCardSelector = '#authPanel .auth-page-content > .relative > .bg-base-100';

async function expectAuthCardAlignment(page, expectedWidth = 'max-width') {
  const cardWidth = () => page.locator(authCardSelector).evaluate(card => card.getBoundingClientRect().width);
  if (expectedWidth === null) await expect.poll(cardWidth).toBeLessThan(390);
  else if (expectedWidth === 'min-width') await expect.poll(cardWidth).toBeGreaterThanOrEqual(448);
  else if (expectedWidth === 'max-width') await expect.poll(cardWidth).toBeLessThanOrEqual(448);
  else await expect.poll(cardWidth).toBe(expectedWidth);
  const layout = await page.locator(authCardSelector).evaluate(card => {
    const cardRect = card.getBoundingClientRect();
    const primary = card.querySelector('.btn-primary').getBoundingClientRect();
    const style = getComputedStyle(card);
    return {
      width: cardRect.width,
      contentLeft: cardRect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
      contentRight: cardRect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
      buttonLeft: primary.left,
      buttonRight: primary.right,
      minWidth: style.minWidth,
      maxWidth: style.maxWidth,
    };
  });
  if (typeof expectedWidth === 'number') expect(layout.width).toBe(expectedWidth);
  if (expectedWidth === 'min-width') expect(layout.minWidth).toBe('448px');
  if (expectedWidth === 'max-width') expect(layout.maxWidth).toBe('448px');
  expect(layout.buttonLeft).toBeCloseTo(layout.contentLeft, 0);
  expect(layout.buttonRight).toBeCloseTo(layout.contentRight, 0);
}

async function expectPasswordFieldAlignment(page, passwordSelector, referenceSelector) {
  const layout = await page.locator(passwordSelector).evaluate((input, reference) => {
    const referenceInput = document.querySelector(reference);
    const wrapper = input.parentElement;
    const toggle = wrapper.querySelector('[data-auth-password-toggle]');
    const textStart = element => {
      const style = getComputedStyle(element);
      return element.getBoundingClientRect().left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    };
    const wrapperRect = wrapper.getBoundingClientRect();
    const toggleRect = toggle.getBoundingClientRect();
    return {
      referenceTextStart: textStart(referenceInput),
      passwordTextStart: textStart(input),
      fieldCenterY: wrapperRect.top + wrapperRect.height / 2,
      toggleCenterY: toggleRect.top + toggleRect.height / 2,
    };
  }, referenceSelector);
  expect(Math.abs(layout.passwordTextStart - layout.referenceTextStart)).toBeLessThanOrEqual(1);
  expect(layout.toggleCenterY).toBeCloseTo(layout.fieldCenterY, 0);
}

test.beforeAll(async () => {
  const app = express(); registerEditorRuntime(app);
  app.use(express.json());
  app.post('/api/admin/pages/preview', (req, res) => res.json({ html: sanitizePagePreview(req.body.html) }));
  app.get('/api/config', (req, res) => res.json({
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en'], languageCatalog: [], captcha: { enabled: false },
  }));
  app.get('/api/auth/me', (req, res) => res.json({
    user: { username: 'Admin', role: 'administrator', isPrimaryAdmin: true }, csrfToken: 'test',
  }));
  app.get('/api/profile/passkeys', (_req, res) => res.json({ passkeys: [], available: true }));
  app.get('/api/pages', (req, res) => res.json({
    pages: [pageData], categories: [], homePageSlug: 'home', page: pageData, reactions: [],
  }));
  app.get('/api/pages/:slug', (req, res) => res.json({ page: pageData, reactions: [] }));
  app.put('/api/admin/pages/:slug', (req, res) => res.json({ ok: true, slug: req.params.slug, space: 'main' }));
  app.get('/api/admin/categories', (req, res) => res.json({ categories: [] }));
  app.get('/api/admin/pages', (req,res) => res.json({ pages: [pageData], categories: [], homePageSlug: 'home' }));
  app.get('/api/admin/pages/:slug', (req,res) => res.json({ page: pageData }));
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use('/vendor/prism', express.static(path.join(process.cwd(), 'node_modules', 'prismjs')));
  app.use('/vendor/fontawesome', express.static(path.join(process.cwd(), 'node_modules', '@fortawesome', 'fontawesome-free')));
  app.get(/^\/(?:admin|profile)(?:\/.*)?$/, (req, res) => res.sendFile(path.join(process.cwd(), 'public', 'index.html')));
  app.get('/home',(req,res)=>res.sendFile(path.join(process.cwd(),'public','index.html')));
  app.use(express.static(path.join(process.cwd(), 'public')));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/dashboard', route => route.fulfill({ json: {
    version: '1.6.5', timeZone: 'America/Guayaquil', updatePermission: false,
    totals: { users: 8, visitors: 24, pages: 12, reactions: 33, happy: 20, neutral: 9, sad: 4 },
    series: [{ day: '2026-11-26', users: 7, visitors: 10, pages: 11, happy: 18, neutral: 8, sad: 3 },
      { day: '2026-11-27', users: 8, visitors: 14, pages: 12, happy: 20, neutral: 9, sad: 4 }],
  }}));
  await page.addInitScript(() => {
    window.TxDialog = { fire: async () => ({ isConfirmed: true }) };
    document.cookie = 'teralth_cookie_consent=accepted; path=/';
  });
});

test('direct editor URLs respect permissions and the selected documentation space', async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ json: { site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Main' }, { slug: 'guide', name: 'Guide' }], languages: ['en'], captcha: { enabled: false } } }));
  let detailReads = 0;
  await page.route('**/api/admin/pages', route => {
    const space = route.request().headers()['x-wiki-space'];
    return route.fulfill({ json: { pages: [{ ...pageData, id: space === 'guide' ? 2 : 1 }], categories: [] } });
  });
  await page.route('**/api/admin/pages/home', route => { detailReads++; return route.fulfill({ json: { page: pageData } }); });
  await page.goto(`${origin}/admin/pages/edit/1?space=guide`);
  await expect(page.locator('.Toastify__toast')).toBeVisible();
  await expect(page.locator('#editTitle')).toHaveCount(0);
  expect(detailReads).toBe(0);
  await page.goto(`${origin}/admin/pages/edit/2?space=guide`);
  await expect(page.locator('#editTitle')).toHaveValue('Home');
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: { id: 2, role: 'custom', permissions: ['admin.view', 'pages.delete'] }, csrfToken: 'test' } }));
  await page.goto(`${origin}/admin/pages/edit/1?space=main`);
  await expect(page.locator('#editTitle')).toHaveCount(0);
  await expect(page.locator('#newPage')).toBeHidden();
  await expect(page.locator('.Toastify__toast')).toBeVisible();
  await page.goto(`${origin}/admin/pages/edit/1?space=missing`);
  await expect(page.locator('#pageErrorScreen')).toBeVisible();
});

test('page editor has a reloadable URL, stable ID and protected browser history', async ({ page }) => {
await page.goto(origin+'/admin/dashboard');await expect(page).toHaveURL(origin+'/admin');await page.locator('[data-tab="pages"]').click();await page.locator('.edit-page').click();await expect(page).toHaveURL(origin+'/admin/pages/edit/1?space=main');await page.reload();await expect(page.locator('#savePage')).toBeEnabled();await page.getByRole('tab',{name:'Edit',exact:true}).click();await expect(page.locator('#editTitle')).toHaveValue('Home');await page.locator('#editTitle').fill('Unsaved title');await page.locator('#cancelEditor').click();const dialog=page.locator('dialog.tx-dialog');await expect(dialog).toBeVisible();await dialog.locator('.dialog-cancel').click();await expect(page.locator('#editTitle')).toHaveValue('Unsaved title');await page.locator('#cancelEditor').click();await dialog.locator('.dialog-confirm').click();await expect(page).toHaveURL(origin+'/admin/pages?space=main');await expect(page.locator('#pageRows')).toBeVisible();await page.goto(origin+'/admin/pages?space=main');await page.locator('#newPage').click();await expect(page).toHaveURL(origin+'/admin/pages/new?space=main');await page.reload();await expect(page.locator('#savePage')).toBeEnabled();await page.getByRole('tab',{name:'Edit',exact:true}).click();await expect(page.locator('#editTitle')).toHaveValue('');await page.goto(origin+'/admin/pages/edit/999?space=main');await expect(page.locator('#editTitle')).toHaveCount(0);await expect(page.locator('.Toastify__toast')).toBeVisible();
});

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`table controls insert without leaking into content at ${width}px in ${theme}`, async ({ page }) => {
await page.setViewportSize({width,height:900});await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);await page.goto(origin+'/admin/pages');await page.locator('.edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await page.evaluate(()=>{const editor=window.tinymce.get('editContent');editor.setContent('<p>Before</p><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>One</td><td>Two</td></tr><tr><td>Three</td><td>Four</td></tr></tbody></table><p>After</p>');});const content=page.locator('#editContent');const command=async name=>page.evaluate(name=>{const editor=window.tinymce.get('editContent');editor.selection.select(editor.getBody().querySelector('th'));editor.execCommand(name);},name);await command('mceTableInsertColBefore');await expect(content.locator('tr').first().locator('th')).toHaveCount(3);await command('mceTableInsertColAfter');await expect(content.locator('tr').first().locator('th')).toHaveCount(4);await command('mceTableInsertRowBefore');await command('mceTableInsertRowAfter');await expect(content.locator('tr')).toHaveCount(5);await expect(content.locator('tbody')).toContainText('One');const stored=await content.evaluate(element=>({html:window.editorContentHtml(element),markup:window.editorMarkupFromHtml(element.innerHTML)}));expect(stored.html).not.toMatch(/data-mce-|editor-table|data-table-action|scroll-active|<button/);expect(stored.markup).not.toMatch(/editor-table|data-table-action|scroll-active|<button/);await page.screenshot({path:test.info().outputPath('table-controls.png')});
});
}

for (const tool of ['special-chars', 'text-color', 'highlight', 'image']) {
  test(`editor ${tool} dialog binds controls on its first opening`, async ({ page }) => {
const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();if(tool==='image'||tool==='special-chars'){const name=tool==='image'?'Insert/edit image':'Special character';await clickEditorTool(page,name);const dialog=page.locator('.tox-dialog');await expect(dialog).toBeVisible();if(tool==='image')await expect(dialog.getByRole('tab',{name:'Upload',exact:true})).toBeVisible();await dialog.locator('.tox-dialog__footer').getByRole('button',{name:tool==='special-chars'?'Close':'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);await clickEditorTool(page,name);await expect(dialog).toBeVisible();await dialog.locator('.tox-dialog__footer').getByRole('button',{name:tool==='special-chars'?'Close':'Cancel',exact:true}).click();}else{const property=tool==='text-color'?'forecolor':'hilitecolor';await page.evaluate(property=>{const editor=window.tinymce.get('editContent');editor.selection.select(editor.getBody().querySelector('p'),true);editor.execCommand(property==='forecolor'?'ForeColor':'HiliteColor',false,'#bb4455');},property);expect(await page.locator('#editContent').innerHTML()).toContain('#bb4455');}expect(errors).toEqual([]);
});
}

test('editor markup keeps external-link fields inert and rejects unsafe link protocols', async ({ page }) => {
await page.goto(origin+'/admin/pages');const result=await page.evaluate(()=>{const unsafe='<img src=x onerror=window.__editorXss=true>',encoded=encodeURIComponent(unsafe),holder=document.createElement('div');holder.innerHTML=window.editorHtmlFromMarkup('[external-link-v2 title="'+encoded+'" description="" url="'+encodeURIComponent('javascript:alert(1)')+'" target="blank"][/external-link-v2]');return{html:holder.innerHTML,links:[...holder.querySelectorAll('a')].map(link=>link.getAttribute('href')),images:holder.querySelectorAll('img').length,ran:window.__editorXss};});expect(result.images).toBe(0);expect(result.links.every(href=>!href||!href.startsWith('javascript:'))).toBe(true);expect(result.ran).toBeUndefined();
});

for (const width of [390, 768, 1440]) {
  for (const theme of ['dark', 'light']) {
    test(`profile settings and security stay usable at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
      await page.route('**/api/profile', route => route.request().method() === 'GET' ? route.fulfill({ json: {
        user: { id: 1, username: 'Admin', email: 'admin@example.test', roleName: 'Administrator', roleColor: '#36a269', createdAt: '2026-01-02T12:00:00Z', twoFactorEnabled: false },
        profile: { fullName: 'Admin Person', preferredLanguage: 'en', loginNotifications: true, avatar: '' },
        connections: [{ provider: 'google', name: 'Google', linked: null }],
      } }) : route.fulfill({ json: { ok: true } }));
      await page.goto(`${origin}/profile`);
      await expect(page.locator('#adminPanel h1')).toHaveText('Summary');
      await expect(page.locator('#profileContent')).toContainText('02/01/2026');
      await page.locator('#accountLink').click();
      await expect(page.locator('[data-user-action="profile"]')).toBeVisible();
      await expect(page.locator('[data-user-action="password"]')).toHaveCount(0);
      await expect(page.locator('.profile-role')).toHaveClass(/role-badge/);
      await expect(page.locator('.profile-role')).toHaveCSS('color', 'rgb(54, 162, 105)');
      const logout = page.locator('[data-user-action="logout"]');
      await expect(logout).not.toHaveClass(/danger-button/);
      await expect(logout).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(logout).toHaveCSS('color', theme === 'light' ? 'rgb(180, 35, 50)' : 'rgb(224, 82, 96)');
      await logout.hover();
      await expect(logout).toHaveCSS('color', theme === 'light' ? 'rgb(180, 35, 50)' : 'rgb(224, 82, 96)');
      await page.goto(`${origin}/profile/settings`);
      await expect(page.locator('#profileSettings')).toBeVisible();
      const settingsBox = await page.locator('#profileSettings').boundingBox();
      const emailBox = await page.locator('#profileEmail').boundingBox();
      expect(emailBox.y - settingsBox.y - settingsBox.height).toBeGreaterThanOrEqual(15);
      await expect(page.locator('#profileSettings')).toHaveCSS('border-top-width', '1px');
      await page.locator('#profileSettings [name=fullName]').fill('Updated Name');
      const save = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/profile'));
      await page.locator('#profileSettings button[type=submit]').click();
      expect((await save).postDataJSON().fullName).toBe('Updated Name');
      await page.goto(`${origin}/profile/security`);
      await expect(page.locator('#profilePassword')).toBeVisible();
      await expect(page.locator('#profileEnable2fa')).toBeVisible();
      const passwordBox = await page.locator('#profilePassword').boundingBox();
      const securityBox = await page.locator('#profileContent > section').filter({ has: page.locator('#profileEnable2fa') }).boundingBox();
      expect(securityBox.y - passwordBox.y - passwordBox.height).toBeGreaterThanOrEqual(15);
      const passkeysBox = await page.locator('#profilePasskeys').boundingBox();
      expect(passkeysBox.y - securityBox.y - securityBox.height).toBeGreaterThanOrEqual(15);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}

for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`profile avatar replaces initials after upload and persists at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', 'base64');
    let avatar = '/media/bbbbbbbbbbbbbbbb.png';
    await page.route('**/media/*.png', route => route.fulfill({ contentType: 'image/png', body: png }));
    await page.route('**/api/profile', route => route.fulfill({ json: route.request().method() === 'GET' ? {
      user: { id: 1, username: 'Nejeh', email: 'nejeh@example.test', roleName: 'Reader', roleColor: '#36a269', createdAt: '2026-01-02T12:00:00Z' },
      profile: { fullName: '', preferredLanguage: 'en', loginNotifications: true, avatar }, connections: [],
    } : { ok: true } }));
    await page.route('**/api/profile/avatar', route => {
      if (route.request().method() === 'DELETE') {
        avatar = '';
        return route.fulfill({ json: { avatar } });
      }
      avatar = '/media/aaaaaaaaaaaaaaaa.png';
      return route.fulfill({ json: { avatar } });
    });
    await page.goto(`${origin}/profile/settings`);
    if (width < 680) await page.locator('#openSidebar').click();
    await expect(page.locator('.sidebar .admin-brand-logo')).toHaveAttribute('src', avatar);
    await expect(page.locator('.tx-photo-upload img')).toHaveAttribute('src', avatar);
    await expect(page.locator('.tx-photo-upload').getByRole('button', { name: 'Delete photo' })).toBeEnabled();
    if (width < 680) await page.locator('#closeSidebar').click();
    await page.locator('#profileSettings input[type=file]').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png });
    await page.locator('#profileSettings button[type=submit]').click();
    if (width < 680) await page.locator('#openSidebar').click();
    await expect(page.locator('.sidebar .admin-brand-logo')).toHaveAttribute('src', '/media/aaaaaaaaaaaaaaaa.png');
    await expect(page.locator('.admin-brand-initials')).toHaveCount(0);
    if (width < 680) await page.locator('#closeSidebar').click();
    await page.reload();
    await expect(page.locator('.tx-photo-upload img')).toHaveAttribute('src', '/media/aaaaaaaaaaaaaaaa.png');
    await expect(page.locator('.tx-photo-upload img')).toBeVisible();
    expect(await page.locator('.tx-photo-upload img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('.tx-photo-upload').getByRole('button', { name: 'Delete photo' })).toBeEnabled();
    await page.locator('.tx-photo-upload').getByRole('button', { name: 'Delete photo' }).click();
    await page.locator('#profileSettings button[type=submit]').click();
    await expect(page.locator('.admin-brand-initials')).toHaveText('NE');
    await expect(page.locator('.sidebar .admin-brand-logo')).toHaveCount(0);
    await page.goto(`${origin}/profile`);
    await expect(page.locator('.admin-brand-initials')).toHaveText('NE');
    expect(await page.locator('link[href="/buttons.css"]').count()).toBe(0);
  });
}

for (const width of [390, 1440]) {
  for (const theme of ['dark', 'light']) {
    test(`profile details and QR align at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
      await page.route('**/api/profile', route => route.fulfill({ json: {
        user: { id: 1, username: 'Reader', email: 'reader@example.test', roleName: 'Reader', roleColor: '#36a269', createdAt: '2026-01-02T12:00:00Z', twoFactorEnabled: false },
        profile: { fullName: '', preferredLanguage: 'en', loginNotifications: true, avatar: '' },
        connections: [{ provider: 'google', name: 'Google', linked: null }],
      } }));
      await page.route('**/api/auth/two-factor/setup', route => route.fulfill({ json: {
        qr: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', secret: 'PREVIEWONLYNOTAREALSECRET',
      } }));
      await page.goto(`${origin}/profile`);
      const rows = page.locator('.profile-account-details > div');
      await expect(rows).toHaveCount(2);
      await expect(rows.first().locator('dt')).toHaveText('Email address');
      await expect(rows.first().locator('dd')).toHaveText('reader@example.test');
      await expect(rows.last().locator('dd')).toHaveText('2FA disabled');
      await page.goto(`${origin}/profile/notifications`);
      const notificationsSwitch = page.getByRole('switch', { name: 'Enable sign-in notifications' });
      await expect(notificationsSwitch).toBeVisible();
      await expect(page.locator('#notificationPreferences')).not.toContainText('Enable');
      const save = page.locator('#notificationPreferences > button');
      await expect(save).toBeVisible();
      expect((await save.boundingBox()).width).toBeLessThan(width < 680 ? 200 : 250);
      await page.goto(`${origin}/profile/connections`);
      const link = page.locator('[data-profile-provider]');
      await expect(link).toBeVisible();
      expect((await link.boundingBox()).width).toBeLessThan(150);
      await page.goto(`${origin}/profile/security`);
      await page.locator('#profileEnable2fa').click();
      const popup = page.locator('.tx-dialog');
      const qr = popup.locator('.two-factor-qr');
      await expect(qr).toBeVisible();
      const qrBox = await qr.boundingBox(), secretBox = await popup.locator('.two-factor-secret').boundingBox();
      expect(Math.abs(qrBox.x + qrBox.width / 2 - secretBox.x - secretBox.width / 2)).toBeLessThan(2);
      await expect(popup.locator('.two-factor-secret')).toHaveCSS('text-align', 'center');
      await popup.locator('.dialog-cancel').click();
    });
  }
}

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) for (const linked of [false, true]) {
  test(`profile connection password prompt is labelled and compact for ${linked ? 'unlink' : 'link'} at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
    let writes = 0, isLinked = linked;
    await page.route('**/api/profile', route => route.fulfill({ json: {
      user: { id: 1, username: 'Reader', email: 'reader@example.test', roleName: 'Reader', createdAt: '2026-01-02T12:00:00Z', twoFactorEnabled: false },
      profile: { preferredLanguage: 'en', loginNotifications: true, avatar: '' },
      connections: [{ provider: 'discord', name: 'Discord', linked: isLinked ? { displayName: 'Dummy reader' } : null }],
    } }));
    await page.route('**/api/profile/connections/discord{,/start}', async route => {
      writes++;
      expect(route.request().postDataJSON()).toEqual({ password: 'Dummy-current-password' });
      expect(route.request().method()).toBe(linked ? 'DELETE' : 'POST');
      isLinked = !linked;
      await route.fulfill({ json: linked ? { ok: true } : { url: `${origin}/profile/connections` } });
    });
    await page.goto(`${origin}/profile/connections`);
    await page.locator('[data-profile-provider="discord"]').click();
    const popup = page.locator('.profile-password-popup');
    const input = popup.getByLabel('Enter your current password', { exact: true });
    const confirm = popup.locator('.dialog-confirm'), cancel = popup.locator('.dialog-cancel');
    await expect(popup.locator('.dialog-title')).toHaveText(linked ? 'Unlink connection' : 'Link connection');
    await expect(input).toHaveAttribute('type', 'password');
    await expect(input).toHaveAttribute('autocomplete', 'current-password');
    await expect(input).toBeFocused();
    await expect(confirm).toBeDisabled();
    await expect(cancel).toBeEnabled();
    const popupBox = await popup.boundingBox(), inputBox = await input.boundingBox();
    expect(popupBox.width).toBeLessThanOrEqual(Math.min(416, width - 32));
    expect(inputBox.width).toBeLessThanOrEqual(320);
    expect(Math.abs(inputBox.x + inputBox.width / 2 - popupBox.x - popupBox.width / 2)).toBeLessThan(2);
    await expect(popup).toHaveCSS('background-color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(17, 17, 17)');
    await popup.evaluate(element => Promise.all(element.getAnimations().filter(animation => animation.effect.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {}))));
    await page.screenshot({ path: test.info().outputPath('password-dialog.png') });
    for (const value of ['', 'Dummy-current-password', '']) {
      await input.fill(value);
      if (value) await expect(confirm).toBeEnabled(); else await expect(confirm).toBeDisabled();
      await expect(cancel).toBeEnabled();
      await cancel.click();
      await expect(popup).toHaveCount(0);
      expect(writes).toBe(0);
      await expect(page.locator('[data-profile-provider="discord"]')).toBeFocused();
      await page.locator('[data-profile-provider="discord"]').click();
    }
    await input.fill('Dummy-current-password');
    await expect(confirm).toBeEnabled();
    await input.fill('');
    await expect(confirm).toBeDisabled();
    await expect(cancel).toBeEnabled();
    await input.fill('Dummy-current-password');
    await page.locator('.dialog-confirm').click();
    await expect.poll(() => writes).toBe(1);
    await expect(page.locator('.profile-password-popup')).toHaveCount(0);
  });
}

for (const locale of ['en', 'es']) {
  test(`profile language selector shows full names and saves codes in ${locale}`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('wiki-language', value), locale);
    await page.route('**/api/config', route => route.fulfill({ json: { site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }], languages: ['en', 'es'], languageCatalog: [], captcha: { enabled: false } } }));
    let saved;
    await page.route('**/api/profile', route => {
      if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ json: {
        user: { id: 1, username: 'Reader', email: 'reader@example.test', roleName: 'Reader', twoFactorEnabled: false },
        profile: { fullName: '', preferredLanguage: 'es', avatar: '' }, connections: [],
      } });
    });
    await page.goto(`${origin}/profile/settings`);
    const select = page.locator('#profileSettings [name="preferredLanguage"]');
    await expect(select).toHaveValue('es');
    await expect(select.locator('option')).toHaveText(locale === 'es' ? ['Inglés', 'Español'] : ['English', 'Spanish']);
    await select.selectOption('en');
    await page.locator('#profileSettings button[type="submit"]').click();
    await expect.poll(() => saved?.preferredLanguage).toBe('en');
  });
}

test('saved site images are previewed and Delete clears the logo or restores the default favicon', async ({ page }) => {
  const logoUrl = '/media/1111111111111111.png';
  const uploadedLogoUrl = '/media/2222222222222222.webp';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', 'base64');
  let config = {
    site: { name: 'Teralth Wiki', logo: logoUrl },
    spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en'], captcha: { enabled: false },
  };
  let submitted, uploads = 0;
  await page.route('**/api/config', route => route.fulfill({ json: config }));
  await page.route('**/media/*', route => route.fulfill({ contentType: 'image/png', body: png }));
  await page.route('**/api/admin/uploads', route => {
    uploads++;
    return route.fulfill({ status: 201, json: { url: uploadedLogoUrl, mime: 'image/webp', alt: 'Logo' } });
  });
  await page.route('**/api/admin/settings', route => {
    submitted = route.request().postDataJSON();
    config = { ...config, site: { ...config.site, ...submitted } };
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="settings"]').click();

  const logo = page.locator('#siteLogoFile');
  const favicon = page.locator('#faviconFile');
  const logoControl = logo.locator('xpath=following-sibling::div[contains(@class,"tx-photo-upload")]');
  const faviconControl = favicon.locator('xpath=following-sibling::div[contains(@class,"tx-photo-upload")]');
  await expect(logoControl.locator('img')).toHaveAttribute('src', logoUrl);
  await expect(faviconControl.locator('img')).toHaveAttribute('src', '/assets/favicon.svg');
  await expect(logoControl.locator('img')).toBeVisible();
  await expect(faviconControl.locator('img')).toBeVisible();
  expect(await logoControl.locator('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(logoControl.getByRole('button', { name: 'Delete photo' })).toBeEnabled();
  await expect(faviconControl.getByRole('button', { name: 'Delete photo' })).toBeEnabled();
  await expect(page.locator('#resetFavicon')).toHaveCount(0);
  const previewBox = await faviconControl.locator('img').boundingBox();
  const uploadBox = await faviconControl.getByRole('button', { name: 'Upload photo' }).boundingBox();
  expect(Math.abs(previewBox.y + previewBox.height / 2 - uploadBox.y - uploadBox.height / 2)).toBeLessThan(2);
  expect(uploadBox.x).toBeGreaterThan(previewBox.x + previewBox.width);
  await expect(faviconControl.getByRole('button', { name: 'Upload photo' })).toHaveClass(/primary-button/);

  await logo.setInputFiles({ name: 'new-logo.png', mimeType: 'image/png', buffer: png });
  await expect.poll(() => uploads).toBe(1);
  await expect(logoControl.locator('img')).toHaveAttribute('src', uploadedLogoUrl);
  await expect(logoControl.locator('img')).toBeVisible();
  await expect(logoControl.getByRole('button', { name: 'Delete photo' })).toBeEnabled();
  expect(await logoControl.locator('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.logo).toBe(uploadedLogoUrl);
  await page.reload();
  await page.locator('#adminNavigation [data-tab="settings"]').click();
  await expect(logoControl.locator('img')).toHaveAttribute('src', uploadedLogoUrl);
  await expect(logoControl.locator('img')).toBeVisible();
  expect(await logoControl.locator('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(logoControl.getByRole('button', { name: 'Delete photo' })).toBeEnabled();

  await logoControl.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.locator('#siteLogo')).toHaveValue('');
  await expect(logoControl.locator('img')).toBeHidden();
  await faviconControl.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.locator('#faviconPath')).toHaveValue('/assets/favicon.svg');
  await expect(faviconControl.locator('img')).toHaveAttribute('src', '/assets/favicon.svg');

  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.logo).toBe('');
  await expect.poll(() => submitted?.favicon).toBe('/assets/favicon.svg');
});

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`recovery confirmation uses the compact labelled password prompt at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
    await page.route('**/api/profile', route => route.fulfill({ json: {
      user: { id: 1, username: 'Reader', roleName: 'Reader', twoFactorEnabled: true }, profile: { preferredLanguage: 'en', avatar: '' }, connections: [],
    } }));
    let writes = 0;
    await page.route('**/api/auth/two-factor/recovery', route => {
      writes++; expect(route.request().postDataJSON()).toEqual({ password: 'Dummy-current-password' });
      return route.fulfill({ json: { codes: ['DUMMY-RECOVERY-CODE'] } });
    });
    await page.goto(`${origin}/profile/security`);
    await page.locator('#profileRecovery').click();
    const popup = page.locator('.profile-password-popup'), input = popup.getByLabel('Enter your current password', { exact: true });
    await expect(popup.locator('.dialog-title')).toHaveText('Generate new recovery codes');
    await expect(popup.locator('.dialog-content > p')).toHaveText('Previous codes will be invalidated.');
    await expect(popup.locator('.dialog-confirm')).toBeDisabled();
    await expect.poll(async () => {
      const box = await popup.boundingBox(), field = await input.boundingBox();
      return Math.min(field.x - box.x, box.x + box.width - field.x - field.width);
    }).toBeGreaterThanOrEqual(20);
    const box = await popup.boundingBox(), field = await input.boundingBox();
    expect(field.width).toBeLessThanOrEqual(320);
    expect(field.x - box.x).toBeGreaterThanOrEqual(20);
    expect(box.x + box.width - field.x - field.width).toBeGreaterThanOrEqual(20);
    await input.fill('Dummy-current-password');
    await expect(popup.locator('.dialog-confirm')).toBeEnabled();
    await input.fill('');
    await expect(popup.locator('.dialog-confirm')).toBeDisabled();
    await expect(popup.locator('.dialog-cancel')).toBeEnabled();
    await popup.locator('.dialog-cancel').click();
    await expect(popup).toHaveCount(0); expect(writes).toBe(0);
    await page.locator('#profileRecovery').click();
    await page.getByLabel('Enter your current password', { exact: true }).fill('Dummy-current-password');
    await page.locator('.dialog-confirm').click();
    await expect(page.locator('.two-factor-codes')).toContainText('DUMMY-RECOVERY-CODE');
    expect(writes).toBe(1);
    await page.locator('.dialog-confirm').click();
  });
}

test('admin connections render masked configuration and login lists configured providers', async ({ page }) => {
  await delaySweetAlertDidOpen(page);
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki', logo: '/assets/favicon.svg' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en', 'es'], registrationEnabled: true,
    captcha: { enabled: true, provider: 'recaptcha', variant: 'v2_checkbox', siteKey: 'test-key' },
  } }));
  await page.route('https://www.google.com/recaptcha/api.js**', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.grecaptcha = { ready: callback => callback(), render: slot => { slot.innerHTML = \'<div style="width:304px;height:78px"></div>\'; return 1; }, reset: () => {} };',
  }));
  await page.route('**/api/admin/connections', route => route.fulfill({ json: {
    connections: [{ provider: 'google', clientId: 'public-client-id', redirectUri: 'https://wiki.test/auth/oauth/google/callback' }],
    providers: [{ provider: 'google', name: 'Google', redirectUri: 'https://wiki.test/auth/oauth/google/callback' }],
  } }));
  await page.goto(`${origin}/admin/connections`);
  await expect(page.locator('#connectionRows')).toContainText('Google');
  await expect(page.locator('[data-edit-connection="google"]')).toBeVisible();
  await expect(page.locator('[data-delete-connection="google"]')).toBeVisible();
  await page.locator('[data-edit-connection="google"]').click();
  await expect(page.locator('.tx-dialog #connectionRedirect')).toHaveValue('https://wiki.test/auth/oauth/google/callback');
  await expect(page.locator('.tx-dialog #connectionSecret')).toHaveValue('');
  await page.locator('.dialog-cancel').click();
  await page.route('**/api/auth/connections', route => route.fulfill({ json: { connections: [
    { provider: 'github', name: 'GitHub' },
    { provider: 'google', name: 'Google' },
    { provider: 'discord', name: 'Discord' },
  ] } }));
  await page.addInitScript(() => localStorage.setItem('wiki-theme', 'dark'));
  await page.route('**/login', route => route.fulfill({ path: path.join(process.cwd(), 'public', 'index.html') }));
  await page.route('**/register', route => route.fulfill({ path: path.join(process.cwd(), 'public', 'index.html') }));
  await page.goto(`${origin}/login`);
  await expect(page.locator('#authPanel.flyonui-auth-shell')).toBeVisible();
  await expect(page.locator('#authPanel')).toContainText('Sign in');
  await expect(page.locator(authCardSelector)).toBeVisible();
  await expectAuthCardAlignment(page, 'min-width');
  await expect(page.locator('#flyonuiZipAuthStyles')).toHaveAttribute('href', '/assets/dist/css/auth-pages.css');
  await expect(page.locator('#flyonuiZipAuthStyles')).toHaveAttribute('media', 'all');
  await expect(page.locator('#authPanel .auth-page-brand-name')).toHaveText('Teralth Wiki');
  await expect(page.locator('#authPanel .auth-page-brand-logo')).toHaveAttribute('src', '/assets/favicon.svg');
  await expect(page.locator('#authPanel .auth-page-brand-mark')).toHaveCSS('border-width', '0px');
  await expect(page.getByRole('button', { name: 'Change theme' })).toBeVisible();
  await expect(page.locator('#authThemeToggle i')).toHaveClass(/fa-sun/);
  await expect(page.locator('#authLanguage')).toBeVisible();
  await expect(page.locator('.auth-page-header')).toHaveCSS('position', 'static');
  await expect(page.locator('#loginId')).toHaveClass('input');
  await expect(page.locator('#loginId')).toHaveAttribute('placeholder', 'Enter your email address');
  await expect.poll(() => page.locator(authCardSelector).evaluate(card => getComputedStyle(card).padding)).toBe('32px');
  const darkAuthStyles = await page.locator('.flyonui-auth-page').evaluate(element => {
    const pageStyle = getComputedStyle(element);
    const providerStyle = getComputedStyle(element.querySelector('[data-oauth-login]'));
    return {
      background: pageStyle.backgroundColor,
      backgroundImage: pageStyle.backgroundImage,
      providerBackground: providerStyle.backgroundColor,
    };
  });
  expect(darkAuthStyles.backgroundImage).toContain('radial-gradient');
  expect(darkAuthStyles.backgroundImage).not.toContain('url(');
  await expect(page.getByLabel('Email address*')).toBeVisible();
  await expect(page.locator('#rememberMe')).toBeVisible();
  await expect(page.locator('#rememberMeHelp')).toHaveCount(0);
  await expect(page.locator('#authPanel .captcha-wrap')).toBeVisible();
  await expect(page.locator('#authPanel')).not.toContainText('Login as User');
  await expect(page.locator('#authPanel')).not.toContainText('Login as Admin');
  const password = page.locator('#loginPass');
  const passwordToggle = page.getByRole('button', { name: 'Show password' });
  await expect.poll(() => passwordToggle.evaluate(button => getComputedStyle(button).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect.poll(() => passwordToggle.evaluate(button => getComputedStyle(button).borderLeftWidth)).toBe('0px');
  await expectPasswordFieldAlignment(page, '#loginPass', '#loginId');
  const primaryButton = page.locator('#authPanel #authForm button[type=submit]');
  const buttonTheme = await primaryButton.evaluate(button => {
    const read = () => ({
      foreground: getComputedStyle(button).color,
      background: getComputedStyle(button).getPropertyValue('--btn-color').trim(),
      foregroundToken: (() => {
        const probe = document.createElement('span');
        probe.className = 'btn btn-primary';
        probe.style.color = 'var(--btn-fg)';
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      })(),
      siteAccent: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim(),
    });
    const previousTheme = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'dark';
    const dark = read();
    document.documentElement.dataset.theme = 'light';
    const light = read();
    document.documentElement.dataset.theme = previousTheme;
    return { dark, light };
  });
  expect(buttonTheme.dark.background).toBe(buttonTheme.dark.siteAccent);
  expect(buttonTheme.light.background).toBe(buttonTheme.light.siteAccent);
  expect(buttonTheme.dark.foreground).toBe(buttonTheme.dark.foregroundToken);
  expect(buttonTheme.light.foreground).toBe(buttonTheme.light.foregroundToken);
  await expect(password).toHaveAttribute('type', 'password');
  await passwordToggle.click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(page.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-password-visible]')).toBeHidden();
  await expect(page.locator('[data-password-hidden]')).toBeVisible();
  const flyonStyles = await page.locator('#authPanel #authForm button[type=submit]').evaluate(button => {
    const styles = getComputedStyle(button);
    return { backgroundImage: styles.backgroundImage, gradient: button.classList.contains('btn-gradient'), primary: getComputedStyle(document.documentElement).getPropertyValue('--color-primary').trim() };
  });
  expect(flyonStyles.gradient).toBe(true);
  expect(flyonStyles.backgroundImage).not.toBe('none');
  expect(flyonStyles.primary).not.toBe('');
  const providerButtons = page.locator('#authPanel [data-oauth-login]');
  await expect(providerButtons).toHaveCount(3);
  await expect(providerButtons.nth(0)).toHaveClass(/btn-neutral/);
  await expect(providerButtons.nth(0)).not.toHaveClass(/btn-text/);
  expect(darkAuthStyles.providerBackground).not.toBe('rgba(0, 0, 0, 0)');
  await page.locator('#authThemeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('body')).toHaveClass(/light/);
  await expect(page.locator('#authThemeToggle i')).toHaveClass(/fa-moon/);
  const lightAuthStyles = await page.locator('.flyonui-auth-page').evaluate(element => {
    const pageStyle = getComputedStyle(element);
    const providerStyle = getComputedStyle(element.querySelector('[data-oauth-login]'));
    return {
      background: pageStyle.backgroundColor,
      backgroundImage: pageStyle.backgroundImage,
      providerBackground: providerStyle.backgroundColor,
    };
  });
  expect(lightAuthStyles.backgroundImage).toContain('radial-gradient');
  expect(lightAuthStyles.backgroundImage).not.toContain('url(');
  expect(lightAuthStyles.background).not.toBe(darkAuthStyles.background);
  expect(lightAuthStyles.providerBackground).not.toBe(darkAuthStyles.providerBackground);
  await page.locator('#authThemeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#authThemeToggle i')).toHaveClass(/fa-sun/);
  await expect(providerButtons.nth(0)).toContainText('Google');
  await expect(providerButtons.nth(1)).toContainText('Discord');
  await expect(providerButtons.nth(2)).toContainText('GitHub');
  await expect(providerButtons.nth(0).locator('img')).toHaveAttribute('src', '/assets/img/icons/brands/google.png');
  await expect(page.locator('#authPanel a[href="/register"]')).toBeVisible();
  const documentWidth = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(documentWidth.document, JSON.stringify(documentWidth)).toBeLessThanOrEqual(documentWidth.viewport);
  await page.goto(`${origin}/register`);
  await expect(page.locator('#authPanel.flyonui-auth-shell')).toBeVisible();
  await expect(page.locator('#authPanel')).toContainText('Sign Up');
  await expect(page.locator(authCardSelector)).toBeVisible();
  await expectAuthCardAlignment(page);
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.locator('#authPanel #policyagreement')).toBeVisible();
  await expect(page.locator('#authPanel .auth-provider-list [data-oauth-login]')).toHaveCount(3);
  await expect(page.locator('#authPanel .captcha-wrap')).toBeVisible();
  await expect(page.locator('#authPanel a[href="/login"]')).toBeVisible();
  await expectPasswordFieldAlignment(page, '#regPass', '#registerEmail');
  await expectPasswordFieldAlignment(page, '#regConfirm', '#registerEmail');
  await page.goto(`${origin}/login`);
  await page.locator('#authLanguage').selectOption('es');
  await expect(page.locator('#authLanguage')).toHaveValue('es');
  await expect(page.getByRole('button', { name: 'Cambiar tema' })).toBeVisible();
  await expect(page.locator('label[for="rememberMe"]')).toHaveText('Recordarme');
});

test('password recovery, email verification and two-factor screens use the copied auth layouts', async ({ page }) => {
  let pendingTwoFactor = false;
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en'], registrationEnabled: true, captcha: { enabled: false },
  } }));
  await page.route('**/api/auth/me', route => route.fulfill({ json: pendingTwoFactor
    ? { user: null, csrfToken: 'test-csrf', pendingTwoFactor: true }
    : { user: null, csrfToken: 'test-csrf' } }));
  await page.route('**/api/auth/two-factor/verify', route => route.fulfill({
    status: 400, json: { error: 'Invalid code' },
  }));
  await page.route('**/api/auth/reset-account', route => route.fulfill({ json: { email: 'account@example.test' } }));
  await page.route(/\/reset(?:\?.*)?$/, route => route.fulfill({ path: path.join(process.cwd(), 'public', 'index.html') }));
  await page.route(url => new URL(url).pathname === '/verify', route => route.fulfill({
    path: path.join(process.cwd(), 'public', 'index.html'),
  }));
  await page.route('**/two-factor', route => route.fulfill({ path: path.join(process.cwd(), 'public', 'index.html') }));

  await page.goto(`${origin}/reset`);
  await expect(page.locator('#authPanel')).toContainText('Forgot Password?');
  await expect(page.locator('#forgotEmail')).toBeVisible();
  await expect(page.locator('#forgotUsername')).toHaveCount(0);
  await expectAuthCardAlignment(page);

  await page.goto(`${origin}/reset?token=reset-token`);
  await expect(page.locator('#authPanel')).toContainText('Reset Password');
  await expect(page.locator('#resetPass')).toBeVisible();
  await expect(page.locator('#resetConfirm')).toBeVisible();
  await expect(page.locator('#resetEmail')).toHaveValue('account@example.test');
  await expectAuthCardAlignment(page);
  await expectPasswordFieldAlignment(page, '#resetPass', '#resetEmail');
  await expectPasswordFieldAlignment(page, '#resetConfirm', '#resetEmail');

  await page.goto(`${origin}/verify?token=verify-token`);
  await expect(page.locator(authCardSelector)).toBeVisible();
  await expect(page.locator('#confirmEmail')).toBeVisible();
  await expectAuthCardAlignment(page);

  pendingTwoFactor = true;
  await page.goto(`${origin}/two-factor`);
  await expect(page.locator('[data-pin-input]')).toBeVisible();
  await expect(page.locator('#flyonuiZipAuthStyles')).toHaveAttribute('media', 'all');
  await expectAuthCardAlignment(page);
  const recoveryRow = page.locator('#twoFactorForm > div.flex.items-center.justify-between');
  const recoveryRowBox = await recoveryRow.boundingBox();
  const recoveryLink = await page.locator('#useRecovery').boundingBox();
  expect(recoveryLink.x + recoveryLink.width).toBeCloseTo(recoveryRowBox.x + recoveryRowBox.width, 0);
  const digits = page.locator('[data-two-factor-digit]');
  await expect(digits).toHaveCount(6);
  for (let index = 0; index < 6; index++) await digits.nth(index).fill(String(index + 1));
  await expect(page.locator('#twoFactorCode')).toHaveValue('123456');
  const verificationResponse = page.waitForResponse(response => response.url().endsWith('/api/auth/two-factor/verify'));
  await page.locator('#twoFactorForm button[type=submit]').click();
  const response = await verificationResponse;
  expect(response.status()).toBe(400);
  expect(response.request().postDataJSON()).toEqual({ code: '123456', recovery: false });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/\/(?:login|register)$/, route => route.fulfill({ path: path.join(process.cwd(), 'public', 'index.html') }));
  for (const route of ['/login', '/register', '/reset', '/reset?token=reset-token', '/verify?token=verify-token', '/two-factor']) {
    pendingTwoFactor = route === '/two-factor';
    await page.goto(`${origin}${route}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator(authCardSelector)).toBeVisible();
    await expect(page.locator('#authThemeToggle')).toBeVisible();
    await expect(page.locator('#authLanguage')).toBeVisible();
    await expectAuthCardAlignment(page, null);
    const mobileLayout = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(mobileLayout.document).toBeLessThanOrEqual(mobileLayout.viewport);
  }
  const pinRows = await page.locator('[data-pin-input] input').evaluateAll(inputs =>
    new Set(inputs.map(input => Math.round(input.getBoundingClientRect().top))).size);
  expect(pinRows).toBe(1);
});

test('admin home opens the Dashboard with grouped navigation and site overview', async ({ page }) => {
  await page.goto(`${origin}/admin`);
  await expect(page.locator('#flyonuiZipAuthStyles')).toHaveCount(0);
  await expect(page.locator('#adminPanel h1')).toHaveText('Dashboard');
  await expect(page.locator('.admin-brand')).toContainText('Teralth Wiki');
  await expect(page.locator('.admin-brand')).toBeVisible();
  expect((await page.locator('.admin-brand').boundingBox()).y).toBeLessThan(45);
  await expect(page.locator('#adminNavigation .admin-nav-group')).toHaveCount(6);
  await expect(page.locator('#adminNavigation [data-tab="dashboard"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#adminTopbarContext')).toBeVisible();
  await expect(page.locator('#adminViewWiki')).toHaveAttribute('target', '_blank');
  await expect(page.locator('#breadcrumbs')).toContainText('Administration');
  await expect(page.locator('.dashboard-metric')).toHaveCount(3);
  await expect(page.locator('.dashboard-chart-panel')).toContainText('Site activity');
  await expect(page.locator('.dashboard-chart-legend')).toBeVisible();
  await expect(page.locator('.dashboard-reaction-total')).toHaveCount(0);
  await expect(page.locator('#dashboardUpdateStatus')).toContainText('unavailable for this role');
});

for (const [theme, expected] of [['light', 'rgb(229, 229, 229)'], ['dark', 'rgb(32, 32, 32)']]) {
  test(`initial loading skeleton uses the ${theme} theme palette`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('wiki-theme', initialTheme), theme);
    await page.route('**/api/config', async route => {
      await new Promise(resolve => setTimeout(resolve, 1600));
      await route.continue();
    });
    await page.goto(`${origin}/`);
    const skeleton = page.locator('.skeleton-block').first();
    await expect(skeleton).toBeVisible();
    await expect.poll(() => skeleton.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(expected);
    await expect(page.locator('#globalLoader')).toHaveCSS('background-color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(9, 9, 9)');
    await expect(page.locator('.skeleton-sidebar')).toHaveCSS('background-color', theme === 'light' ? 'rgb(250, 250, 250)' : 'rgb(17, 17, 17)');
  });
}

  test('users paginate in groups of 15 and controls still work on later pages', async ({ page }) => {
    const users = Array.from({ length: 166 }, (_, i) => ({
      id: i + 1, username: `User ${i + 1}`, email: `user${i + 1}@example.test`,
      role: 'user', verified_at: '2026-01-01',
    }));
    await page.route('**/api/admin/users', route => route.fulfill({
      json: { users, roles: [{ roleKey: 'user', name: 'User' }, { roleKey: 'editor', name: 'Editor' }] },
    }));
    let updated;
    await page.route('**/api/admin/users/*/role', route => {
      updated = route.request().url();
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto(`${origin}/admin/pages`);
    await page.locator('#adminNavigation [data-tab="users"]').click();
    const pager = page.locator('.user-pagination');
    await expect(page.locator('.user-row:visible')).toHaveCount(15);
    await expect(pager.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await pager.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('.user-row:visible').first()).toContainText('User 16');
    await page.locator('.user-row:visible').first().locator('select').selectOption('editor');
    await expect.poll(() => updated).toContain('/16/role');
    await pager.getByRole('button', { name: 'Page 12' }).click();
    await expect(page.locator('.user-row:visible')).toHaveCount(1);
    await expect(pager.getByRole('button', { name: 'Next' })).toBeDisabled();
    await pager.getByRole('button', { name: 'Previous' }).click();
    await expect(page.locator('.user-row:visible')).toHaveCount(15);
    await pager.getByRole('button', { name: 'Page 1', exact: true }).click();
    await expect(page.locator('.user-row:visible').first()).toContainText('User 1');
  });

  test('spoiler editor creates, renames, preserves nested widgets through source mode and saves', async ({ page }) => {
await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await clickEditorTool(page,"Spoiler");let dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Reveal details');await dialog.getByRole('button',{name:'Save',exact:true}).click();await page.evaluate(()=>{const editor=window.tinymce.get('editContent'),spoiler=editor.getBody().querySelector('.wiki-spoiler');editor.selection.select(spoiler.querySelector('summary'),true);editor.ui.registry.getAll().buttons.wikieditspoiler.onAction();});await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Renamed <spoiler>');await dialog.getByRole('button',{name:'Save',exact:true}).click();await page.evaluate(()=>{const editor=window.tinymce.get('editContent');editor.getBody().querySelector('.spoiler-body').innerHTML='<div class="hint success" data-callout="success"><div class="hint-body"><p>Nested callout</p></div></div><div class="wiki-code-group"><div class="wiki-code-file" data-language="text" data-filename="example.txt"><pre><code>Example</code></pre></div></div>';editor.dispatch('change');});await clickEditorTool(page,"Source code");await expect(page.locator('.cm-editor')).toBeVisible();await page.locator('dialog.tx-dialog').getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.locator('#editContent .wiki-spoiler .hint.success')).toHaveCount(1);await expect(page.locator('#editContent .wiki-spoiler .wiki-code-file')).toHaveCount(1);const saved=page.waitForRequest(request=>request.method()==='PUT'&&request.url().includes('/api/admin/pages/'));await page.locator('#savePage').click();const content=(await saved).postDataJSON().content.en;expect(content).toContain('Renamed &lt;spoiler&gt;');expect(content).toContain('wiki-spoiler');expect(content).toContain('hint success');expect(content).toContain('wiki-code-file');expect(content).not.toMatch(/data-mce-|data-wiki-ui|editor-spoiler-delete| open=/);
});

  test('spoiler deletion removes only the chosen block', async ({ page }) => {
await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await clickEditorTool(page,"Spoiler");const dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Details');await dialog.getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('#editContent .wiki-spoiler')).toHaveCount(1);const overflow=page.getByRole('button',{name:'Reveal or hide additional toolbar items',exact:true});if(await overflow.getAttribute('aria-expanded')==='true')await overflow.click();await page.locator('#editContent .wiki-spoiler summary').hover();await page.getByRole('button',{name:'Move or edit block',exact:true}).click();await page.locator('dialog.tx-dialog').getByRole('button',{name:'Delete',exact:true}).click();await expect(page.locator('#editContent .wiki-spoiler')).toHaveCount(0);await expect(page.locator('#editContent')).toContainText('Documentation.');
});

  test('native spoiler and code-file inputs stay inside their respective dialog panels', async ({ page }) => {
await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await clickEditorTool(page,"Spoiler");const dialog=page.locator('.tox-dialog'),input=dialog.getByRole('textbox',{name:'Title',exact:true});await input.fill('Title typed on first opening');await expect(input).toHaveValue('Title typed on first opening');const box=await input.boundingBox();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await clickEditorTool(page,"Code files");const field=dialog.getByRole('textbox',{name:'File name',exact:true});await expect(field).toBeVisible();const other=await field.boundingBox(),panel=await field.locator('..').boundingBox();expect(box.width).toBeGreaterThan(200);expect(other.width).toBeGreaterThan(200);expect(other.x).toBeGreaterThanOrEqual(panel.x);expect(other.x+other.width).toBeLessThanOrEqual(panel.x+panel.width+1);await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});

for (const width of [1440, 390]) {
  test(`administration navigation and separate page editor at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages`);
    await expect(page.locator('#pageRows .edit-page')).toBeVisible();
    if (width < 680) await page.locator('#openSidebar').click();
    await expect(page.locator('#adminNavigation [data-tab]')).toHaveCount(20);
    await expect(page.locator('#adminNavigation [data-tab="jobs"]')).toBeVisible();
    await expect(page.locator('#spacePicker')).toBeHidden();
    await expect(page.locator('#searchInput')).toBeHidden();
    await expect(page.locator('#supportCard')).toBeHidden();
    await page.locator('#adminNavigation [data-tab="categories"]').click();
    await expect(page.locator('#adminNavigation [data-tab="categories"]')).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(/\/admin\/categories\?space=main$/);
    await expect(page.locator('#adminContent')).toContainText('Navigation categories');
    if (width < 680) await page.locator('#openSidebar').click({ timeout: 5000 });
    await page.locator('#adminNavigation [data-tab="pages"]').click();
    await expect(page).toHaveURL(/\/admin\/pages\?space=main$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/categories\?space=main$/);
    await expect(page.locator('#adminNavigation [data-tab="categories"]')).toHaveAttribute('aria-current', 'page');
    await page.goForward();
    await expect(page).toHaveURL(/\/admin\/pages\?space=main$/);
    if (width < 680) await page.locator('#openSidebar').click({ timeout: 5000 });
    await page.locator('#adminNavigation [data-tab="pages"]').click({ timeout: 5000 });
    await page.locator('#pageRows .edit-page').click({ timeout: 5000 });
    await expect(page.locator('#editorHeading')).toHaveText('Edit page: Home');
    if(width>940)await expect(page.locator('#sidebar')).toBeVisible();
    await expect(page.locator('#pageRows')).toBeHidden();
    await expect(page.locator('#pageEditorOutlineLinks')).toContainText('Getting started');
    if (width > 940) {
      const editor = await page.locator('#pageEditor').boundingBox();
      const toc = await page.locator('.admin-editor-outline').boundingBox();
      expect(toc.x).toBeGreaterThan(editor.x + editor.width);
    }
    await page.getByRole('tab',{name:'Edit',exact:true}).click();await page.locator('#editTitle').fill('Updated');
    await expect(page.locator('#editorHeading')).toHaveText('Edit page: Updated');
    const savedRequest = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes('/api/admin/pages/'));
    await page.locator('#savePage').click({ timeout: 5000 });
    expect((await savedRequest).postDataJSON().titles.en).toBe('Updated');
    await expect(page.locator('#pageEditor')).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/editor-mode/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });

}

test('admin section URL opens the requested tab without a main-space query', async ({ page }) => {
  await page.route('**/api/admin/users', route => route.fulfill({ json: { users: [], roles: [] } }));
  await page.goto(`${origin}/admin/users`);
  await expect(page.locator('#adminNavigation [data-tab="users"]')).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(/\/admin\/users$/);
});

test('activity logs search only on click and paginate ten records at a time', async ({ page }) => {
  const requests = [];
  await page.route('**/api/admin/logs*', async route => {
    const url = new URL(route.request().url()),
      pageNumber = Number(url.searchParams.get('page') || 1),
      search = url.searchParams.get('search') || '';
    requests.push({ page: pageNumber, search });
    const total = search ? 1 : 120,
      logs = search
        ? [{ id: 120, occurredAt: '2026-11-08T12:00:00Z', username: 'Admin', actionKey: 'captcha.enabled', detail: 'Cloudflare Turnstile' }]
        : Array.from({ length: 10 }, (_, index) => ({
            id: 120 - (pageNumber - 1) * 10 - index,
            occurredAt: '2026-11-08T12:00:00Z',
            username: `Admin ${pageNumber}`,
            actionKey: 'smtp.tested',
            detail: '',
          }));
    await route.fulfill({ json: { logs, page: pageNumber, total, totalPages: Math.ceil(total / 10) } });
  });
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="logs"]').click();
  await expect(page.getByRole('columnheader', { name: 'Log #' })).toBeVisible();
  await expect(page.locator('#auditLogRows tr')).toHaveCount(10);
  await expect(page.locator('#auditLogPagination')).toContainText('12');
  await page.locator('#auditLogPagination').getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => requests.at(-1)?.page).toBe(2);
  await expect(page.locator('#auditLogRows')).toContainText('Admin 2');
  const search = page.locator('#auditLogSearch');
  await search.fill('admin');
  await search.press('Enter');
  await expect.poll(() => requests.length).toBe(2);
  await page.locator('#auditLogSearchButton').click();
  await expect.poll(() => requests.at(-1)).toEqual({ page: 1, search: 'admin' });
  await expect(page.locator('#auditLogRows tr')).toHaveCount(1);
  await expect(page.locator('#auditLogRows')).toContainText('Enabled CAPTCHA verification with Cloudflare Turnstile.');
});

test('Jobs is available beside Logs to roles with logs.view', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({
    json: { user: { username: 'Editor', permissions: ['admin.view', 'pages.create_edit', 'logs.view'] }, csrfToken: 'test' },
  }));
  await page.route('**/api/admin/jobs**', route => route.fulfill({ json: {
    jobs: [{ id: 123, status: 'queued', category: 'SMTP', action: 'Send email', createdAt: '2026-11-23T10:00:00Z', errorCode: null }],
    page: 1, total: 1, totalPages: 1, timeZone: 'America/Guayaquil',
  } }));
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="jobs"]').click();
  await expect(page).toHaveURL(/\/admin\/jobs$/);
  await expect(page.getByRole('heading', { name: 'Server jobs' })).toBeVisible();
  await expect(page.locator('#jobsRows')).toContainText('Send email');
  await expect(page.locator('#jobsRows')).toContainText('Queued');
});

test('administration navigation respects permissions', async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({
      json: { user: { username: 'Editor', permissions: ['admin.view', 'pages.create_edit'] }, csrfToken: 'test' },
    }));
    await page.goto(`${origin}/admin/pages`);
    await expect(page.locator('#adminNavigation [data-tab]')).toHaveCount(2);
    await expect(page.locator('#adminNavigation [data-tab="dashboard"]')).toBeVisible();
    await expect(page.locator('#adminNavigation [data-tab="pages"]')).toBeVisible();
    await expect(page.locator('#adminNavigation [data-tab="jobs"]')).toHaveCount(0);
    await expect(page.locator('#adminNavigation [data-tab="users"]')).toHaveCount(0);
});

test('general settings and languages retain their existing controls', async ({ page }) => {
    await page.goto(`${origin}/admin/pages`);
    await page.locator('#adminNavigation [data-tab="settings"]').click({ timeout: 5000 });
    await expect(page.locator('#siteName')).toBeVisible();
    await expect(page.locator('#saveSettings')).toBeVisible();
    await page.locator('#adminNavigation [data-tab="languages"]').click({ timeout: 5000 });
    await expect(page.locator('#addLanguage')).toBeVisible();
    await expect(page.locator('#saveLanguages')).toBeVisible();
});

test('administration header stays inside the right column and scrolls with settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="settings"]').click();
  await expect(page.locator('#siteName')).toBeVisible();
  const header = page.locator('.topbar');
  const headerBox = await header.boundingBox();
  const sidebarBox = await page.locator('#sidebar').boundingBox();
  expect(headerBox.x).toBeGreaterThanOrEqual(sidebarBox.x + sidebarBox.width);
  await expect(header).toHaveCSS('position', 'relative');
  await expect(header).toHaveCSS('border-radius', '0px');
  const readingArea = page.locator('.reading-layout');
  await readingArea.evaluate(element => { element.scrollTop = 500; });
  await expect.poll(() => readingArea.evaluate(element => element.scrollTop)).toBeGreaterThan(300);
  expect((await header.boundingBox()).y).toBeLessThan(headerBox.y - 300);
  await readingArea.evaluate(element => { element.scrollTop = 0; });
  await page.locator('#accountLink').click();
  await expect(page.locator('#userMenu')).toBeVisible();
});

for (const permission of ['settings.identity', 'settings.support', 'settings.seo']) {
  test(`general settings exposes only ${permission} to a limited role`, async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({
      json: { user: { username: 'Editor', permissions: ['admin.view', permission] }, csrfToken: 'test' },
    }));
    await page.goto(`${origin}/admin/pages`);
    await page.locator(permission === 'settings.support' ? '#adminNavigation [data-tab="support-card"]' : '#adminNavigation [data-tab="settings"]').click();
    await expect(page.locator('#siteName')).toBeVisible({ visible: permission === 'settings.identity' });
    await expect(page.locator('#supportTitleInput')).toBeVisible({ visible: permission === 'settings.support' });
    await expect(page.locator('#seoDescription')).toBeVisible({ visible: permission === 'settings.seo' });
    let submitted;
    await page.route('**/api/admin/settings', route => {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true } });
    });
    if (permission === 'settings.identity') await page.locator('#siteName').fill('Updated');
    if (permission === 'settings.support') await page.locator('#supportTitleInput').fill('Support');
    if (permission === 'settings.seo') await page.locator('#seoDescription').fill('Description');
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted).toBeTruthy();
    expect(Boolean(submitted.support)).toBe(permission === 'settings.support');
    expect(Boolean(submitted.seo)).toBe(permission === 'settings.seo');
  });
}

test('role editor groups current permissions and preserves selection on save', async ({ page }) => {
  const roles = [
    { roleKey: 'administrator', name: 'Administrator', color: '#5865f2', permissions: [], isSystem: true },
    { roleKey: 'user', name: 'User', color: '#64748b', permissions: [], isSystem: true },
    { roleKey: 'editor', name: 'Editor', color: '#64748b', permissions: ['admin.view', 'settings.identity'], isSystem: false },
  ];
  await page.route('**/api/admin/roles', route => route.request().method() === 'GET'
    ? route.fulfill({ json: { roles } }) : route.fulfill({ json: { ok: true } }));
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="roles"]').click();
  const editor = page.locator('[data-role-key="editor"]');
  await editor.locator('.edit-role').click();
  await expect(editor.locator('[data-permission="logs.view"]')).toBeVisible();
  await expect(editor.locator('[data-permission-group="languages"]')).toBeVisible();
  await expect(editor.locator('[data-permission="settings.identity"]')).toBeChecked();
  await editor.locator('[data-permission="settings.support"]').check();
  await editor.locator('[data-permission="settings.seo"]').check();
  await expect(page.locator('.roles-intro')).toContainText('SMTP is available only to the primary administrator');
  const save = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/admin/roles'));
  await page.locator('#saveRoles').click();
  const saved = (await save).postDataJSON().roles.find(role => role.roleKey === 'editor');
  expect(saved.permissions).toEqual(expect.arrayContaining(['admin.view', 'settings.identity', 'settings.support', 'settings.seo']));
});

test('SMTP and CAPTCHA settings keep their controls after grouping', async ({ page }) => {
  await page.route('**/api/admin/smtp', route => route.fulfill({ json: { smtp: {
    host: 'smtp.example.com', port: 587, user: 'user', from: 'user@example.com',
    secure: false, passwordConfigured: true,
  } } }));
  await page.route('**/api/admin/captcha', route => route.fulfill({ json: { captcha: {
    enabled: false, provider: 'recaptcha', variant: 'v3', siteKey: '', secretConfigured: false, minScore: 0.5,
  } } }));
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="smtp"]').click();
  await expect(page.getByRole('heading', { name: 'Mail server' })).toBeVisible();
  await expect(page.locator('#smtpHost')).toHaveValue('smtp.example.com');
  await page.locator('#toggleSmtpPassword').click();
  await expect(page.locator('#smtpPassword')).toBeVisible();
  await page.locator('#toggleTestEmail').click();
  await expect(page.locator('#smtpTestEmail')).toBeVisible();
  await page.locator('#adminNavigation [data-tab="captcha"]').click();
  await expect(page.locator('#captchaProvider')).toBeHidden();
  await expect(page.locator('#saveCaptcha')).toBeVisible();
  await page.locator('#captchaEnabled').check();
  await expect(page.getByRole('heading', { name: 'Provider and type' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Keys' })).toBeVisible();
  await expect(page.locator('#captchaScore')).toBeVisible();
  await page.locator('#captchaProvider').selectOption('hcaptcha');
  await expect(page.locator('#captchaScore')).toBeHidden();
});

for (const width of [1440, 390]) {
  test(`installer puts Setup Key before database configuration and switches engine fields at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/setup/status', route => route.fulfill({ json: { host: '0.0.0.0', port: 3000 } }));
    await page.route('**/api/setup/test-db', route => route.fulfill({ json: { ok: true } }));
    await page.goto(`${origin}/installer.html`);

    await expect(page.locator('.aside-step').nth(0)).toContainText('Setup Key');
    await expect(page.locator('.aside-step').nth(1)).toContainText('Databases');
    await expect(page.locator('.setup-page[data-page="0"] h1')).toHaveText('Setup Key');
    await expect(page.locator('#setupCode')).toBeVisible();
    await expect(page.locator('.setup-page[data-page="1"]')).toBeHidden();

    await page.locator('#setupCode').fill('playwright-test-setup-key');
    await page.locator('#nextSetupKey').click();
    await expect(page.locator('.setup-page[data-page="1"] h1')).toHaveText('Databases');

    await page.locator('#dbType').selectOption('sqlite');
    await expect(page.locator('#dbSqliteFile')).toBeVisible();
    await expect(page.locator('#dbHost')).toBeHidden();
    await expect(page.locator('#dbSslRow')).toBeHidden();

    await page.locator('#dbType').selectOption('mysql');
    await expect(page.locator('#dbHost')).toBeVisible();
    await expect(page.locator('#dbPassword')).toBeVisible();
    await expect(page.locator('#dbSslRow')).toBeVisible();

    await page.locator('#languageToggle').click();
    await expect(page.locator('.setup-page[data-page="1"] h1')).toHaveText('Bases de datos');
  });
}

test('installer body copy and helper text stay legible', async ({ page }) => {
  await page.route('**/api/setup/status', route => route.fulfill({ json: { host: '0.0.0.0', port: 3000 } }));
  await page.goto(`${origin}/installer.html`);
  const bodySize = await page.locator('body').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  const helperSize = await page.locator('#setupCode + small').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  const labelSize = await page.locator('label[for="setupCode"]').evaluate(element => parseFloat(getComputedStyle(element).fontSize));
  expect(bodySize).toBeGreaterThanOrEqual(14);
  expect(helperSize).toBeGreaterThanOrEqual(12);
  expect(labelSize).toBeGreaterThanOrEqual(12);
});

for (const width of [1440, 390]) {
  test(`installer groups website fields and upload controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/api/setup/status', route => route.fulfill({ json: { host: '0.0.0.0', port: 3000 } }));
    await page.route('**/api/setup/test-db', route => route.fulfill({ json: { ok: true } }));
    await page.route('**/api/setup/test-smtp', route => route.fulfill({ json: { ok: true } }));
    await page.goto(`${origin}/installer.html`);
    await page.locator('#setupCode').fill('playwright-test-setup-key');
    await page.locator('#nextSetupKey').click();
    await page.locator('#testDatabase').click();
    await page.locator('#nextDatabase').click();
    await page.locator('#testSmtp').click();
    await page.locator('#nextSmtp').click();
    const identity = page.locator('.setup-group').filter({ has: page.locator('#siteLogo') });
    await expect(identity.getByRole('heading', { name: 'Visual identity' })).toBeVisible();
    await expect(identity.locator('#siteFavicon')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

for (const width of [1440, 390]) {
  test(`identity uploads are consistent and grouped at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages`);
    if (width < 680) await page.locator('#openSidebar').click();
    await page.locator('#adminNavigation [data-tab="settings"]').click();
    const nameField = await page.locator('#siteName').boundingBox();
    const zoneField = await page.locator('#siteTimeZone').boundingBox();
    if (width > 700) expect(Math.abs(nameField.y-zoneField.y)).toBeLessThan(2);
    else expect(zoneField.y-nameField.y-nameField.height).toBeGreaterThanOrEqual(18);
    expect(Math.abs(nameField.height-zoneField.height)).toBeLessThan(2);
    const logo = page.locator('#siteLogoFile'), favicon = page.locator('#faviconFile');
    const styles = async element => element.evaluate(el => {
      const style = getComputedStyle(el);
      return { height: style.minHeight, border: style.borderStyle, background: style.backgroundColor };
    });
    expect(await styles(logo)).toEqual(await styles(favicon));
    const group = page.locator('.settings-group').filter({ has: logo });
    await expect(group.getByRole('heading', { name: 'Visual identity' })).toBeVisible();
    await expect(group.locator('#faviconFile')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.locator('#themeToggle').click();
    expect(await styles(logo)).toEqual(await styles(favicon));
  });
}

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`support card shares the settings switch and public colors at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
    let config = { site: { name: 'Teralth Wiki', support: {} }, spaces: [{ slug: 'main', name: 'Documentation' }], languages: ['en'], captcha: { enabled: false } }, submitted;
    await page.route('**/api/config', route => route.fulfill({ json: config }));
    await page.route('**/api/admin/settings', route => {
      submitted = route.request().postDataJSON();
      config = { ...config, site: { ...config.site, ...submitted } };
      return route.fulfill({ json: { ok: true } });
    });
    await page.route('**/api/admin/captcha', route => route.fulfill({ json: { captcha: { enabled: true, provider: 'recaptcha', variant: 'v3', siteKey: '', secretConfigured: false, minScore: .5 } } }));
    const switchStyle = locator => locator.evaluate(input => {
      const style = getComputedStyle(input);
      return { width: style.width, height: style.height, borderRadius: style.borderRadius, background: style.backgroundColor };
    });
    const colors = preview => page.evaluate(preview => {
      const card = document.getElementById(preview ? 'supportPreviewCard' : 'supportCard');
      const button = document.getElementById(preview ? 'supportPreviewButton' : 'supportLink');
      const title = document.getElementById(preview ? 'supportPreviewTitle' : 'supportTitle');
      const style = element => { const s = getComputedStyle(element); return { background: s.backgroundColor, image: s.backgroundImage, color: s.color }; };
      return { card: style(card), button: style(button), titleColor: getComputedStyle(title).color };
    }, preview);
    await page.goto(`${origin}/admin/captcha`);
    const captchaSwitch = page.locator('#captchaEnabled');
    await expect(captchaSwitch).toBeChecked();
    const checkedStyle = await switchStyle(captchaSwitch);
    await captchaSwitch.uncheck();
    const uncheckedStyle = await switchStyle(captchaSwitch);
    await page.goto(`${origin}/admin/support-card`);
    const toggle = page.getByRole('switch', { name: 'Show support card', exact: true });
    await expect(toggle).toBeChecked();
    expect(await switchStyle(toggle)).toEqual(checkedStyle);
    await expect(toggle.locator('..')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const defaults = await colors(true);
    expect(defaults.button.image).toContain('rgb(129, 60, 240)');
    await page.locator('#supportTitleInput').fill('Keep pending title');
    await toggle.uncheck();
    expect(await switchStyle(toggle)).toEqual(uncheckedStyle);
    await expect(page.locator('.support-editor')).toBeHidden();
    const rowBox = await toggle.locator('..').boundingBox(), saveBox = await page.locator('#saveSettings').boundingBox();
    expect(saveBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height);
    expect(Math.abs(saveBox.x - rowBox.x)).toBeLessThan(2);
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted?.support?.enabled).toBe(false);
    await toggle.check();
    await expect(page.locator('#supportTitleInput')).toHaveValue('Keep pending title');
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted?.support?.enabled).toBe(true);
    await page.goto(origin);
    await expect(page.locator('#supportCard')).toBeVisible();
    await expect.poll(() => colors(false)).toEqual(defaults);
    await page.goto(`${origin}/admin/support-card`);
    for (const [id, value] of Object.entries({ supportBackground:'#112233', supportBackgroundEnd:'#445566', supportButtonBackground:'#334455', supportButtonBackgroundEnd:'#556677' })) await page.locator('#'+id).fill(value);
    const custom = await colors(true);
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted?.support?.buttonBackground).toBe('#334455');
    await page.goto(origin);
    await expect(page.locator('#supportCard')).toBeVisible();
    await expect.poll(() => colors(false)).toEqual(custom);
    await page.goto(`${origin}/admin/support-card`);
    for (const id of ['supportBackground','supportBackgroundEnd','supportButtonBackground','supportButtonBackgroundEnd']) await page.locator('#'+id).fill('');
    await expect(page.locator('#supportButtonBackground + input[type="color"]')).toHaveValue('#813cf0');
    expect(await colors(true)).toEqual(defaults);
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted?.support?.buttonBackground).toBe('');
    await page.goto(origin);
    await expect(page.locator('#supportCard')).toBeVisible();
    await expect.poll(() => colors(false)).toEqual(defaults);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('support translations and SEO settings are saved and applied', async ({ page }) => {
  let config = {
    site: { name: 'Teralth Wiki', sidebarLabel: 'Documentation' },
    spaces: [{ slug: 'main', name: 'Documentation', icon: 'fa-solid fa-book-open' }],
    languages: ['en', 'es'], languageCatalog: [], captcha: { enabled: false },
  };
  await page.route('**/api/config', route => route.fulfill({ json: config }));
  let submitted;
  await page.route('**/api/admin/settings', route => {
    submitted = route.request().postDataJSON();
    config = { ...config, site: { ...config.site, ...submitted } };
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="settings"]').click();
  await expect(page.locator('#pageTitle')).toHaveCount(0);
  await expect(page.locator('#faviconFile')).toBeVisible();
  await page.locator('#siteName').fill('Example');
  await page.locator('#sidebarLabelInput').fill('Footer label');
  await page.locator('#seoDescription').fill('Site description');
  await page.locator('#seoCanonical').fill('https://example.test/docs');
  await page.locator('#seoIndexable').uncheck();
  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.seo).toMatchObject({ description: 'Site description', canonicalBase: 'https://example.test/docs', indexable: false });
  await page.locator('#adminNavigation [data-tab="support-card"]').click();
  await page.locator('#supportTitleInput').fill('Help');
  await page.locator('#supportButtonInput').fill('Contact');
  await expect(page.locator('#supportPreviewTitle')).toHaveText('Help');
  await expect(page.locator('#supportPreviewButtonText')).toHaveText('Contact');
  await page.locator('#supportLanguage').selectOption('es');
  await expect(page.locator('#supportPreviewTitle')).toHaveText('¿Necesitas Ayuda?');
  await page.locator('#supportTitleInput').fill('Ayuda');
  await expect(page.locator('#supportPreviewTitle')).toHaveText('Ayuda');
  await page.locator('#supportDescriptionInput').fill('Estamos aquí');
  await expect(page.locator('#supportPreviewDescription')).toHaveText('Estamos aquí');
  await page.locator('#supportBackground').fill('#112233');
  await page.locator('#supportBackgroundEnd').fill('#445566');
  await page.locator('#supportButtonBackground').fill('#334455');
  await expect(page.locator('#supportPreviewCard')).toHaveCSS('background-image', /linear-gradient/);
  await expect(page.locator('#supportPreviewButton')).toHaveCSS('background-color', 'rgb(51, 68, 85)');
  await page.locator('#supportLanguage').selectOption('en');
  await expect(page.locator('#supportPreviewTitle')).toHaveText('Help');
  await page.locator('#supportLanguage').selectOption('es');
  await expect(page.locator('#supportPreviewDescription')).toHaveText('Estamos aquí');
  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.support).toBeTruthy();
  expect(submitted.support.translations.en.title).toBe('Help');
  expect(submitted.support.translations.es.title).toBe('Ayuda');
  await expect(page.locator('#footerContent')).toHaveText('Footer label');
  await expect(page.locator('#footerCopyright')).toContainText(`© ${new Date().getFullYear()} Example`);
  await expect(page.locator('#supportTitle')).toHaveText('Help');
  await expect(page.locator('#supportCard')).toHaveCSS('background-image', /linear-gradient/);
  await expect(page.locator('#supportLink')).toHaveCSS('background-color', 'rgb(51, 68, 85)');
});

for (const width of [1440, 390]) {
  test(`support preview adapts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages`);
    if (width < 680) await page.locator('#openSidebar').click();
    await page.locator('#adminNavigation [data-tab="support-card"]').click();
    await expect(page.locator('#supportPreviewCard')).toBeVisible();
    const form = await page.locator('.support-editor-fields').boundingBox();
    const preview = await page.locator('.support-preview').boundingBox();
    if (width > 1100) expect(preview.x).toBeGreaterThanOrEqual(form.x + form.width);
    else expect(preview.y).toBeGreaterThanOrEqual(form.y + form.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.locator('#themeToggle').click();
    await expect(page.locator('#supportPreviewCard')).toBeVisible();
  });
}

test('light theme keeps the administration and editor usable', async ({ page }) => {
await page.goto(origin+'/admin/pages');await expect(page.locator('#sidebar')).toHaveCSS('background-color','rgb(17, 17, 17)');await page.locator('#themeToggle').click();await expect(page.locator('body')).toHaveClass(/light/);await expect(page.locator('#sidebar')).toHaveCSS('background-color','rgb(250, 250, 250)');await page.locator('#accountLink').click();await expect(page.locator('#userMenu')).toBeVisible();await page.locator('#accountLink').click();await page.locator('#newPage').click();await expect(page.locator('#pageEditor')).toBeVisible();await expect(page.locator('#savePage')).toBeEnabled();await page.locator('#cancelEditor').click();await expect(page.locator('#pageRows')).toBeVisible();
});

test('editor back confirms unsaved changes and creation keeps its fields',async({page})=>{
await page.goto(origin+'/admin/pages');await page.locator('#newPage').click();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#editorHeading')).toHaveText('Create new page');await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();for(const selector of ['#editIconMode','#editLanguage','#editPageType'])await expect(page.locator(selector)).toBeVisible();await page.locator('#editTitle').fill('Draft');await page.locator('#cancelEditor').click();await page.locator('dialog.tx-dialog .dialog-cancel').click();await expect(page.locator('#pageEditor')).toBeVisible();await page.locator('#cancelEditor').click();await page.locator('dialog.tx-dialog .dialog-confirm').click();await expect(page.locator('#pageRows')).toBeVisible();
});
