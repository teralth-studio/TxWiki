import {clickEditorTool,openEditorPalette} from '../helpers/editor-tools';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { publicScripts, publicStaticOnly, sendPublicHtml } from '../../scripts/public-scripts.js';
import { sanitizePagePreview } from '../helpers/page-policy.js';
let server, origin;
const original = { id: 1, slug: 'home', titles: { en: 'Home', es: 'Inicio' }, content: { en: '<h1>Home</h1><p>English documentation.</p>', es: '<h1>Inicio</h1><p>Documentación.</p>' } };
test.beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.get('/api/config', (_req,res) => res.json({ site: { name: 'Wiki', wipContent: { en: '<p>Maintenance</p>' } }, spaces: [{ slug: 'main', name: 'Docs' }], languages: ['en','es'], captcha: { enabled: false } }));
  app.get('/api/auth/me', (_req,res) => res.json({ user: { id: 1, username: 'Admin', role: 'administrator' }, csrfToken: 'test' }));
  app.get('/api/pages', (_req,res) => res.json({ pages: [original], categories: [], homePageSlug: 'home', page: original }));
  app.get('/api/pages/home', (_req,res) => res.json({ page: original }));
  app.get('/api/admin/pages', (_req,res) => res.json({ pages: [original], categories: [] }));
  app.get('/api/admin/pages/home', (_req,res) => res.json({ page: original }));
  app.get('/api/admin/editor/capabilities',(_req,res)=>res.json({capabilities:{sourceCode:true,internalNotes:true,iframe:true},iframe:require(require('../../scripts/project-layout').publicFile('wiki-editor-settings.js')).iframe,endpoints:require(require('../../scripts/project-layout').publicFile('wiki-editor-settings.js')).endpoints}));
  app.post('/api/admin/pages/preview', (req,res) => res.json({ html: sanitizePagePreview(req.body.html) }));
  app.put('/api/admin/pages/home', (req,res) => res.json({ ok: true, slug: 'home', space: 'main', page: { ...original, ...req.body } }));
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use(publicScripts, publicStaticOnly);
  app.get(/.*/, sendPublicHtml('index.html'));
  await new Promise<void>(resolve => { server = app.listen(0,'127.0.0.1', resolve); }); origin = 'http://127.0.0.1:' + server.address().port;
});
test.afterAll(async () => { await new Promise<void>(resolve => server.close(resolve)); });
for (const width of [390,1440]) for (const theme of ['light','dark']) test(`integrated TinyMCE keeps content, layout, settings and theme at ${width} ${theme}`, async ({page}) => {
  const errors:string[]=[]; page.on('pageerror',error=>errors.push(error.message));
  await page.setViewportSize({width,height:900});
  await page.addInitScript(theme=>{localStorage.setItem('wiki-theme',theme); document.cookie='teralth_cookie_consent=accepted; path=/';},theme);
  await page.goto(origin+'/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage'),JSON.stringify(errors)).toBeEnabled();
  await expect(page.locator('.wiki-editor-preview')).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('.editor-toolbar')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Bold',exact:true})).toHaveCount(0);
  const editor = () => page.evaluate(()=>(window as any).tinymce.get('editContent').id);
  const id=await editor();
  await page.locator('#editContent').fill('Changed content');
  await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();
  await page.locator('#editLanguage').selectOption('es');

  await expect(page.locator('#editContent')).toContainText('Documentación');
  await page.locator('#editLanguage').selectOption('en');

  await expect(page.locator('#editContent')).toContainText('Changed content');
  expect(await editor()).toBe(id);
  await page.locator('#themeToggle').click();
  const palette = await openEditorPalette(page);
  await palette.getByRole('searchbox').fill('Bold');
  await expect(palette.getByRole('button',{name:'Bold',exact:true})).toBeVisible();
  await clickEditorTool(page,"Source code");
  await expect(page.locator('dialog.tx-dialog')).toBeVisible();
  await page.locator('dialog.tx-dialog').getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.locator('dialog.tx-dialog')).toHaveCount(0);
  const saved = page.waitForRequest(req=>req.method()==='PUT' && req.url().endsWith('/api/admin/pages/home'));
  await page.locator('#savePage').click();
  const payload=(await saved).postDataJSON();
  expect(payload.content.en).toContain('Changed content'); expect(payload.content.es).toContain('Documentación');
  expect(payload.content.en).not.toContain('data-mce-');
  await expect(page.locator('.Toastify__toast')).toContainText('Page saved');
  expect(page.url()).toContain('/admin/pages/edit/1?space=main');
  expect(errors).toEqual([]);
  await page.screenshot({path:test.info().outputPath('tinymce.png')});
});
test('readers do not receive editing tabs or load the TinyMCE runtime', async ({page})=>{
  await page.route('**/api/auth/me',route=>route.fulfill({json:{user:null,csrfToken:'reader'}}));
  const runtime:string[]=[];page.on('request',req=>{if(req.url().includes('/vendor/tinymce/'))runtime.push(req.url());});
  await page.goto(origin+'/home?tab=edit');await expect(page.getByRole('article')).toBeVisible();
  await expect(page.locator('#pageLevelTabs')).toHaveCount(0);expect(runtime).toEqual([]);
});
test('admin editor URLs keep the administration shell',async({page})=>{
  await page.goto(origin+'/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();await expect(page).toHaveURL(origin+'/admin/pages/edit/1?space=main');
  await expect(page.locator('#adminNavigation')).toBeVisible();await expect(page.locator('.topbar')).toBeHidden();
});
test('new pages remain editable in an empty wiki and unpublished pages use authorized data',async({page})=>{
  await page.route('**/api/admin/pages',route=>route.fulfill({json:{pages:[],categories:[]}}));
  await page.goto(origin+'/admin/pages/new?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();
  await expect(page.locator('#editTitle')).toHaveValue('');
  await expect(page.locator('#pageErrorScreen')).toHaveCount(0);
});
for (const width of [390, 1440]) test(`fullscreen is available from the editor palette at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(() => { document.cookie='teralth_cookie_consent=accepted; path=/'; });
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  await expect(page.locator('.wiki-tinymce-toolbar, .tox-menubar')).toHaveCount(0);
  await clickEditorTool(page, 'Fullscreen');
  await expect(page.locator('html > body')).toHaveClass(/wiki-editor-fullscreen/);
  await page.keyboard.press('Escape');
  await expect(page.locator('html > body')).not.toHaveClass(/wiki-editor-fullscreen/);
});
for (const width of [320, 390]) for (const theme of ['light', 'dark']) test(`editor palette is themed and fits ${width}px ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(selectedTheme => {
    localStorage.setItem('wiki-theme', selectedTheme);
    document.cookie='teralth_cookie_consent=accepted; path=/';
  }, theme);
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  const palette = await openEditorPalette(page);
  const metrics = await palette.evaluate(element => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const probe = document.createElement('span');
    probe.style.background = 'var(--panel)';
    document.body.append(probe);
    const surface = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { left, right, top, bottom, surface, background: getComputedStyle(element).backgroundColor };
  });
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(width);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.bottom).toBeLessThanOrEqual(900);
  expect(metrics.background).toBe(metrics.surface);
  await expect(page.locator('.wiki-tinymce-toolbar, .tox-menubar')).toHaveCount(0);
});
for (const width of [320, 390]) for (const theme of ['light', 'dark']) test(`TinyMCE dialogs stay within ${width}px ${theme} viewports`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((selectedTheme) => {
    localStorage.setItem('wiki-theme', selectedTheme);
    document.cookie = 'teralth_cookie_consent=accepted; path=/';
  }, theme);
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  await clickEditorTool(page, 'Special character');
  const dialog = page.locator('.tox-dialog');
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);
});
