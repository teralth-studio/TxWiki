const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import {clickEditorTool,setEditorSource} from './helpers/editor-tools';
import {classicMenu,waitForClassicEditor} from './helpers/classic-editor';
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
test.beforeAll(async () => {
  const app = express(); registerEditorRuntime(app);
  app.use(express.json());
  app.post('/api/admin/pages/preview', (req, res) => res.json({ html: sanitizePagePreview(req.body.html) }));
  app.get('/api/config', (req, res) => res.json({
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en'], languageCatalog: [], captcha: { enabled: false },
  }));
  app.get('/api/auth/me', (req, res) => res.json({
    user: { id: 1, username: 'Admin', fullName: 'Admin Person', email: 'admin@example.test', createdAt: '2026-01-02T12:00:00Z', role: 'administrator', isPrimaryAdmin: true }, csrfToken: 'test',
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
  app.get(/^\/(?:admin|profile|settings|login|register|reset|verify|two-factor)(?:\/.*)?$/, sendPublicHtml('index.html'));
  app.get('/home',sendPublicHtml('index.html'));
  app.get('/',sendPublicHtml('index.html'));
  app.get(/^\/installer(?:\/[1-7])?$/,sendPublicHtml('installer.html'));
  app.use(publicScripts, publicStaticOnly);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test.beforeEach(async ({ page }) => {
  await page.route('**/api/admin/dashboard', route => route.fulfill({ json: {
    version: '1.6.5', timeZone: 'America/Guayaquil', updatePermission: false,
    visibility: 'public', url: origin, health: {}, recent: [], attention: {},
    totals: { users: 8, visitors: 24, pages: 12, reactions: 33, happy: 20, neutral: 9, sad: 4 },
    series: [{ day: '2026-11-26', users: 7, visitors: 10, pages: 11, happy: 18, neutral: 8, sad: 3 },
      { day: '2026-11-27', users: 8, visitors: 14, pages: 12, happy: 20, neutral: 9, sad: 4 }],
  }}));
  await page.addInitScript(() => {
    window.TxDialog = { fire: async () => ({ isConfirmed: true }) };
    document.cookie = 'teralth_cookie_consent=accepted; path=/';
    if (!localStorage.getItem('txwiki.admin.lang')) localStorage.setItem('txwiki.admin.lang', 'en');
  });
});

test('direct editor URLs respect permissions and the selected documentation space', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  await page.route('**/api/config', route => route.fulfill({ json: { site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Main' }, { slug: 'guide', name: 'Guide' }], languages: ['en'], captcha: { enabled: false } } }));
  let detailReads = 0;
  await page.route('**/api/admin/pages', route => {
    const space = route.request().headers()['x-wiki-space'];
    return route.fulfill({ json: { pages: [{ ...pageData, id: space === 'guide' ? 2 : 1 }], categories: [] } });
  });
  await page.route('**/api/admin/pages/home', route => { detailReads++; return route.fulfill({ json: { page: pageData } }); });
  await page.goto(`${origin}/admin/pages/edit/1?space=guide`);
  const title = page.getByRole('textbox', { name: 'Title *', exact: true });
  await expect(page.getByRole('alert')).toHaveText('Page does not exist.');
  await expect(title).toHaveCount(0);
  expect(detailReads).toBe(0);
  await page.goto(`${origin}/admin/pages/edit/2?space=guide`);
  await expect(title).toHaveValue('Home');
  expect(detailReads).toBe(1);
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: { id: 2, role: 'custom', permissions: ['admin.view', 'pages.delete'] }, csrfToken: 'test' } }));
  await page.goto(`${origin}/admin/pages/edit/1?space=main`);
  await expect(page.getByRole('alert')).toHaveText('You do not have permission to perform this action.');
  await expect(title).toHaveCount(0);
  expect(detailReads).toBe(1);
  await page.goto(`${origin}/admin/pages?space=main`);
  await expect(page.getByRole('link', { name: 'Create page' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await page.unroute('**/api/auth/me');
  await page.goto(`${origin}/admin/pages/edit/1?space=missing`);
  await expect(page.getByRole('alert')).toHaveText('Page does not exist.');
});

test('page editor has a reloadable URL, stable ID and protected browser history', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  const title = page.getByRole('textbox', { name: 'Title *', exact: true });
  const dialog = page.getByRole('alertdialog');
  const pageList = origin + '/admin/pages?space=main';

  await page.goto(origin + '/admin/dashboard');
  await expect(page).toHaveURL(origin + '/admin');
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Pages', exact: true }).click();
  await expect(page).toHaveURL(pageList);
  await page.getByRole('row', { name: /Home/ }).getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(page).toHaveURL(origin + '/admin/pages/edit/1?space=main');
  await page.reload();
  await expect(title).toHaveValue('Home');
  await waitForClassicEditor(page);
  await title.fill('Unsaved title');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await dialog.getByRole('button', { name: 'Continue editing', exact: true }).click();
  await expect(title).toHaveValue('Unsaved title');
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await dialog.getByRole('button', { name: 'Leave without saving', exact: true }).click();
  await expect(page).toHaveURL(pageList);
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('link', { name: 'Create page', exact: true }).click();
  await expect(page).toHaveURL(origin + '/admin/pages/new?space=main');
  await expect(title).toHaveValue('');
  await waitForClassicEditor(page);
  await page.reload();
  await expect(title).toHaveValue('');
  await page.goto(origin + '/admin/pages/edit/999?space=main');
  await expect(page.getByRole('alert')).toHaveText('Page does not exist.');
  await expect(title).toHaveCount(0);
});
test('native editor inserts between blocks and reserves settings for components', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await setEditorSource(page, '<p>First paragraph</p><p>Second paragraph</p>');
  await editor.getByText('First paragraph', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await clickEditorTool(page, 'Heading H2');
  await page.keyboard.type('Between the paragraphs');
  await expect(editor.locator(':scope > p + h2 + p')).toHaveText('Second paragraph');
  await expect(editor.getByRole('heading', { name: 'Between the paragraphs' })).toBeVisible();
  await expect(editor.getByRole('button', { name: /^Edit component:/ })).toHaveCount(0);
  await expect(page.locator('.wiki-block-insert')).toHaveCount(0);
  await editor.getByText('Second paragraph', { exact: true }).click();
  await page.keyboard.press('End');
  await clickEditorTool(page, 'Hint');
  await expect(editor.getByRole('button', { name: 'Edit component: Hint' })).toHaveCount(1);
});

test('an empty editor line keeps the toolbar and has no duplicate insertion controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(origin + '/admin/pages/new?space=main');
  const editor = await waitForClassicEditor(page);
  await editor.locator('p').click();
  await expect(page.getByRole('menubar')).toHaveCount(1);
  await expect(page.locator('.wiki-block-handle, .wiki-block-insert')).toHaveCount(0);
  await expect(editor.getByRole('button', { name: /^Edit component:/ })).toHaveCount(0);
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Undo', exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('empty-editor-menu.png') });
});

test('native component menus insert API reference blocks and provider links', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await editor.getByText('Documentation.', { exact: true }).click();
  await clickEditorTool(page, 'API reference');
  await expect(editor.getByRole('button', { name: 'Edit component: API reference' })).toHaveCount(1);
  await editor.getByText('Documentation.', { exact: true }).click();
  await clickEditorTool(page, 'Jira');
  await editor.getByRole('button', { name: 'Edit component: Jira' }).click();
  const provider = page.getByRole('dialog', { name: 'Jira', exact: true });
  await provider.getByRole('textbox', { name: 'URL', exact: true }).fill('https://team.atlassian.net/browse/DOCS-1');
  await provider.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(provider).toHaveCount(0);
  await clickEditorTool(page, 'Preview');
  const preview = page.locator('.wiki-editor-preview');
  await expect(preview.locator('a[href="https://team.atlassian.net/browse/DOCS-1"]')).toBeVisible();
  await expect(preview.locator('iframe')).toHaveCount(0);
});
test('contextual heading anchors and table headers persist when saving', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await setEditorSource(page, '<h2 id="wiki-h-installation">Installation</h2><table><tbody><tr><td>Method</td><td>Path</td></tr><tr><td>GET</td><td>/site</td></tr></tbody></table>');
  await editor.getByRole('heading', { name: 'Installation' }).click();
  await classicMenu(page, 'Insert', [], 'Edit heading anchor');
  const anchor = page.getByRole('dialog', { name: 'Edit heading anchor', exact: true });
  await anchor.getByRole('textbox', { name: 'Anchor', exact: true }).fill('setup-guide');
  await anchor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor.locator('#wiki-h-setup-guide')).toHaveAttribute('data-anchor-aliases', 'wiki-h-installation');

  await editor.getByRole('cell', { name: 'Method' }).click();
  await page.evaluate(() => window.tinymce.activeEditor.execCommand('mceTableRowType', false, { type: 'header' }));
  await expect(editor.locator('thead th').first()).toHaveText('Method');
  const saved = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/admin/pages/home'));
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  const html = (await saved).postDataJSON().content.en;
  expect(html).toContain('id="wiki-h-setup-guide"');
  expect(html).toContain('data-anchor-aliases="wiki-h-installation"');
  expect(html).toContain('<thead>');
});

test('editing a tab preserves its default status, custom anchor and body', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await setEditorSource(page, '<section class="wiki-tabs"><section class="wiki-tab"><h3>One</h3><div class="wiki-item-body"><p>First tab</p></div></section><section class="wiki-tab" id="wiki-b-tab-two" data-open="true"><h3 id="wiki-h-custom-two" data-heading-anchor="true" data-anchor-aliases="wiki-h-two">Two</h3><div class="wiki-item-body"><p>Second tab</p></div></section></section>');
  const title = editor.locator('#wiki-h-custom-two');
  await title.click();
  await page.evaluate(() => window.tinymce.activeEditor.selection.select(document.getElementById('wiki-h-custom-two'), true));
  await page.keyboard.type('Updated tab');
  const second = editor.locator('.wiki-tab').nth(1);
  await expect(second).toHaveAttribute('data-open', 'true');
  await expect(title).toHaveAttribute('data-anchor-aliases', 'wiki-h-two');
  await expect(title).toHaveText('Updated tab');
  await expect(second.getByText('Second tab')).toBeVisible();
});

test('drawing is editable and saved without its transient canvas', async ({ page }) => {
  const uploaded = '/media/drawing-0001.png';
  await page.route('**/api/admin/uploads', route => route.fulfill({ status: 201, json: { url: uploaded } }));
  await page.route('**' + uploaded, route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAWMB7gGJRbMAAAAASUVORK5CYII=', 'base64'),
  }));
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await editor.getByText('Documentation.', { exact: true }).click();
  await clickEditorTool(page, 'Drawing');
  const canvas = editor.locator(':scope > [data-editor-block] canvas[data-editor-drawing]');
  await expect(canvas).toBeVisible();
  const bounds = await canvas.boundingBox();
  const upload = page.waitForRequest(request => request.url().endsWith('/api/admin/uploads') && request.method() === 'POST');
  await page.mouse.move(bounds.x + 12, bounds.y + 12);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 70, bounds.y + 36, { steps: 5 });
  await page.mouse.up();
  expect((await upload).postData()).toContain('filename="drawing.png"');
  await expect(canvas).toHaveAttribute('data-editor-drawing-source', uploaded);
  const saved = page.waitForRequest(request => request.method() === 'PUT' &&
    request.url().includes('/api/admin/pages/'));
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  const html = (await saved).postDataJSON().content.en;
  expect(html).toContain(uploaded);
  expect(html).not.toContain('<canvas');
});

test('ZIP import lets the author preview and inserts linked sections with uploaded images', async ({ page }) => {
  const { ZipFile } = require('yazl');
  const { importArchive } = require('../scripts/editor-imports');
  const zip = new ZipFile();
  zip.addBuffer(Buffer.from('<h2>First page</h2><a href="next.md">Read next</a><img src="logo.png" alt="Logo">'), 'index.html');
  zip.addBuffer(Buffer.from('Next page content'), 'next.md');
  zip.addBuffer(Buffer.from('image bytes'), 'logo.png');
  zip.end();
  const buffers = [];
  for await (const chunk of zip.outputStream) buffers.push(chunk);
  await page.route('**/api/admin/editor/import/archive', async route => {
    await route.fulfill({ json: await importArchive(route.request().postDataJSON().archive) });
  });
  const uploaded = '/media/archive-logo-0001.png';
  await page.route('**/api/admin/uploads', route => route.fulfill({ status: 201, json: { url: uploaded } }));
  await page.route('**' + uploaded, route => route.fulfill({ status: 200, contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', 'base64') }));
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await editor.getByText('Documentation.', { exact: true }).click();
  await clickEditorTool(page, 'Import ZIP');
  const task = page.getByRole('region', { name: 'Import ZIP' });
  await expect(task).toBeVisible();
  await task.getByLabel('File', { exact: true }).setInputFiles({
    name: 'pages.zip', mimeType: 'application/zip', buffer: Buffer.concat(buffers),
  });
  await task.getByRole('button', { name: 'Continue' }).click();
  await expect(task.getByRole('combobox')).toHaveValue('all');
  await task.locator('summary').filter({ hasText: 'index.html' }).click();
  await expect(task.getByRole('heading', { name: 'First page' })).toBeVisible();
  await expect(editor.getByText('First page')).toHaveCount(0);
  await task.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(editor.getByText('Next page content')).toBeVisible();
  const section = editor.locator('section').filter({ has: page.getByRole('heading', { name: 'next.md' }) });
  const id = await section.getAttribute('id');
  expect(id).toMatch(/^wiki-b-import-/);
  await expect(editor.getByRole('link', { name: 'Read next' })).toHaveAttribute('href', '#' + id);
  await expect(editor.locator('img[alt="Logo"]')).toHaveAttribute('src', uploaded);
});

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`table controls insert without leaking into content at ${width}px in ${theme}`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => localStorage.setItem('txwiki.theme', theme), theme);
    await page.goto(origin + '/admin/pages/edit/1?space=main');
    const content = await waitForClassicEditor(page);
    const save = page.getByRole('button', { name: 'Save draft', exact: true });
    await expect(save).toBeEnabled();
    await page.evaluate(() => {
      window.tinymce.activeEditor.setContent(
        '<p>Before</p><table><thead><tr><th>A</th><th>B</th></tr></thead>' +
        '<tbody><tr><td>One</td><td>Two</td></tr><tr><td>Three</td><td>Four</td></tr></tbody></table><p>After</p>',
      );
    });

    const command = name => page.evaluate(name => {
      const editor = window.tinymce.activeEditor;
      editor.selection.select(editor.getBody().querySelector('th'));
      editor.execCommand(name);
    }, name);
    await command('mceTableInsertColBefore');
    await expect(content.locator('tr').first().locator('th')).toHaveCount(3);
    await command('mceTableInsertColAfter');
    await expect(content.locator('tr').first().locator('th')).toHaveCount(4);
    await command('mceTableInsertRowBefore');
    await command('mceTableInsertRowAfter');
    await expect(content.locator('tr')).toHaveCount(5);
    await expect(content.locator('tbody')).toContainText('One');
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url() === origin + '/api/admin/pages/home' &&
        response.request().method() === 'PUT'),
      save.click(),
    ]);
    expect(response.ok()).toBe(true);
    const stored = response.request().postDataJSON().content.en;
    expect(stored).not.toMatch(/data-mce-|editor-table|data-table-action|scroll-active|<button/);
    expect(stored).toContain('One');
    await expect(page.getByText('Draft', { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('table-controls.png') });
});
}

test('saving a draft does not require a browser animation frame', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  await waitForClassicEditor(page);
  const draft = page.getByRole('button', { name: 'Save draft', exact: true });
  await expect(draft).toBeEnabled();
  const saved = page.waitForResponse(response => response.url().endsWith('/api/admin/pages/home')
    && response.request().method() === 'PUT');
  await draft.evaluate(button => {
    const requestFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    try {
      button.click();
    } finally {
      window.requestAnimationFrame = requestFrame;
    }
  });

  const response = await saved;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toMatchObject({ publicationStatus: 'draft' });
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();
});

for (const theme of ['dark', 'light']) {
  test(`code blocks are legible in the ${theme} page editor`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem('txwiki.theme', theme), theme);
    await page.goto(origin + '/admin/pages/edit/1?space=main');
    const editor = await waitForClassicEditor(page);
    await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/);
    await page.evaluate(() => {
      window.tinymce.activeEditor.setContent(
        '<pre><code>mc.example.org</code></pre><pre class="language-javascript">const port = 25565;</pre>',
      );
    });
    const blocks = editor.locator('pre');
    await expect(blocks).toHaveText(['mc.example.org', 'const port = 25565;']);
    const contrast = await blocks.evaluateAll(blocks => blocks.flatMap(block => {
      const textNodes = [block.querySelector('code') || block, ...block.querySelectorAll('.token')];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      const luminance = value => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = value;
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
        if (alpha !== 255) throw new Error('Code contrast requires an opaque computed color: ' + value);
        const [r, g, b] = [red, green, blue].map(channel => {
          const srgb = Number(channel) / 255;
          return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const surface = luminance(getComputedStyle(block).backgroundColor);
      return textNodes.map(node => {
        const style = getComputedStyle(node);
        const text = luminance(style.color);
        return {
          ratio: (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05),
          shadow: style.textShadow,
        };
      });
    }));
    for (const { shadow, ratio } of contrast) {
      expect(shadow).toBe('none');
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
}

for (const tool of ['special-chars', 'text-color', 'highlight', 'image']) {
  test(`editor ${tool} dialog binds controls on its first opening`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/admin/pages/edit/1?space=main');
    const editor = await waitForClassicEditor(page);
    if (tool === 'special-chars') {
      for (let opening = 0; opening < 2; opening++) {
        await clickEditorTool(page, 'Special character');
        const dialog = page.getByRole('dialog', { name: /Special character/i });
        await expect(dialog.getByRole('tab', { name: 'Mathematical', exact: true })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }
    } else if (tool === 'image') {
      await clickEditorTool(page, 'Block image');
      const image = editor.locator('[data-editor-block="Imagen de bloque"]');
      await expect(image.locator('input[type="file"]')).toBeEnabled();
      for (let opening = 0; opening < 2; opening++) {
        await image.getByRole('button', { name: 'Edit component: Block image' }).click();
        const dialog = page.getByRole('dialog', { name: 'Block image', exact: true });
        await expect(dialog.getByRole('textbox', { name: 'URL', exact: true })).toBeEditable();
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(dialog).toHaveCount(0);
      }
    } else {
      const command = tool === 'text-color' ? 'ForeColor' : 'HiliteColor';
      const paragraph = editor.locator('p').filter({ hasText: 'Documentation.' });
      await paragraph.click();
      await paragraph.evaluate((node, command) => {
        const instance = window.tinymce.activeEditor;
        instance.selection.select(node, true);
        instance.execCommand(command, false, '#bb4455');
      }, command);
      await expect(paragraph.locator('span')).toHaveCSS(tool === 'text-color' ? 'color' : 'background-color', 'rgb(187, 68, 85)');
    }
    expect(errors).toEqual([]);
  });
}

test('editor markup keeps external-link fields inert and rejects unsafe link protocols', async ({ page }) => {
  const unsafe='<img src=x onerror=window.__editorXss=true>',encoded=encodeURIComponent(unsafe);
  const markup='[external-link-v2 title="'+encoded+'" description="" url="'+encodeURIComponent('javascript:alert(1)')+'" target="blank"][/external-link-v2]';
  await page.route('**/api/admin/pages/*',route=>route.fulfill({json:{page:{...pageData,content:{en:markup}}}}));
  await page.goto(origin+'/admin/pages/edit/1?space=main');
  const editor=await waitForClassicEditor(page);
  const result=await editor.evaluate(holder=>({links:[...holder.querySelectorAll('a')].map(link=>link.getAttribute('href')),images:holder.querySelectorAll('img').length,ran:window.__editorXss}));
  expect(result.images).toBe(0);expect(result.links.every(href=>!href||!href.startsWith('javascript:'))).toBe(true);expect(result.ran).toBeUndefined();
});

for (const width of [390, 768, 1440]) {
  for (const theme of ['dark', 'light']) {
    test(`profile settings and security stay usable at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('txwiki.theme', value), theme);
      await page.route('**/api/profile', route => route.request().method() === 'GET' ? route.fulfill({ json: {
        user: { id: 1, username: 'Admin', email: 'admin@example.test', roleName: 'Administrator', roleColor: '#36a269', createdAt: '2026-01-02T12:00:00Z', twoFactorEnabled: false },
        profile: { fullName: 'Admin Person', preferredLanguage: 'en', loginNotifications: true, avatar: '' },
        connections: [{ provider: 'google', name: 'Google', linked: null }],
      } }) : route.fulfill({ json: { ok: true } }));
      
      await page.goto(origin + '/settings');
      await expect(page.getByRole('region', { name: 'Summary' })).toContainText('admin@example.test');
      await expect(page.getByRole('region', { name: 'Summary' })).toContainText('2026');
      await page.getByRole('button', { name: /Account menu/ }).click();
      await expect(page.getByRole('menuitem', { name: 'View profile' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
      await page.goto(origin + '/settings/settings');
      await page.getByRole('textbox', { name: 'Full name' }).fill('Updated Name');
      const changed = page.waitForRequest(req => req.method() === 'PUT' && req.url().endsWith('/api/profile'));
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      expect((await changed).postDataJSON().fullName).toBe('Updated Name');
      await page.goto(origin + '/settings/security');
      await expect(page.getByRole('region', { name: 'Password', exact: true })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Passkeys', exact: true })).toBeVisible();
      const passwordTab = page.getByRole('link', { name: 'Password', exact: true });
      await expect(passwordTab.locator('svg.lucide-key-round')).toHaveCount(1);
      await passwordTab.click();
      await expect(page).toHaveURL(/\/settings\/password$/);
      await expect(passwordTab).toHaveAttribute('aria-current', 'page');
      const passwordSection = page.getByRole('region', { name: 'Password', exact: true });
      await expect(passwordSection).toContainText("Use a long password that you don't reuse on other sites.");
      await expect(page.getByRole('region', { name: 'Passkeys', exact: true })).toHaveCount(0);
      await passwordSection.getByLabel('Current password', { exact: true }).fill('Old-password123!');
      await passwordSection.getByLabel('New password', { exact: true }).fill('Updated-password123!');
      await passwordSection.getByLabel('Confirm password', { exact: true }).fill('Updated-password123!');
      await page.route('**/api/auth/password', route => route.fulfill({ json: { ok: true } }));
      const submission = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/api/auth/password'));
      await passwordSection.getByRole('button', { name: 'Change password' }).click();
      expect((await submission).postDataJSON()).toMatchObject({ currentPassword: 'Old-password123!', password: 'Updated-password123!' });
      await expect(passwordSection.getByLabel('Current password', { exact: true })).toHaveValue('');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
  }
}

for (const [width, theme] of [[390, 'dark'], [1440, 'light']]) {
  test(`profile avatar replaces initials after upload and persists at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('txwiki.theme', value), theme);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', 'base64');
    let avatar = '/media/bbbbbbbbbbbbbbbb.png';
    await page.route('**/api/auth/me', route => route.fulfill({ json: {
      user: { id: 1, username: 'Nejeh', email: 'nejeh@example.test', avatar }, csrfToken: 'test',
    } }));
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
    
    await page.goto(origin + '/settings/settings');
    const image = page.getByRole('region', { name: 'Account profile' }).locator('img');
    await expect(image).toHaveAttribute('src', avatar);
    await page.locator('input[type=file]').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(image).toHaveAttribute('src', '/media/aaaaaaaaaaaaaaaa.png');
    await page.reload();
    await expect(image).toBeVisible();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(image).toHaveCount(0);
    await page.reload();
    await expect(image).toHaveCount(0);
});
}

for (const width of [390, 1440]) {
  for (const theme of ['dark', 'light']) {
    test(`profile details and QR align at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('txwiki.theme', value), theme);
      await page.route('**/api/auth/me', route => route.fulfill({ json: {
        user: { id: 1, username: 'Reader', email: 'reader@example.test', createdAt: '2026-01-02T12:00:00Z' }, csrfToken: 'test',
      } }));
      await page.route('**/api/profile', route => route.fulfill({ json: {
        user: { id: 1, username: 'Reader', email: 'reader@example.test', roleName: 'Reader', roleColor: '#36a269', createdAt: '2026-01-02T12:00:00Z', twoFactorEnabled: false },
        profile: { fullName: '', preferredLanguage: 'en', loginNotifications: true, avatar: '' },
        connections: [{ provider: 'google', name: 'Google', linked: null }],
      } }));
      await page.route('**/api/auth/two-factor/setup', route => route.fulfill({ json: {
        qr: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', secret: 'PREVIEWONLYNOTAREALSECRET',
      } }));
      
      await page.goto(origin + '/settings');
      await expect(page.getByRole('region', { name: 'Summary' })).toContainText('reader@example.test');
      await page.goto(origin + '/settings/notifications');
      const notifications = page.getByRole('region', { name: 'Email notifications' });
      await expect(notifications.getByRole('switch')).toHaveCount(4);
      for (const name of ['New sign-ins', 'New followers', 'New post on your profile', 'Replies']) {
        await expect(notifications.getByRole('switch', { name })).toBeVisible();
      }
      const save = page.getByRole('button', { name: 'Save', exact: true });
      expect((await save.boundingBox()).width).toBeLessThan(250);
      await page.goto(origin + '/settings/connections');
      const link = page.getByRole('button', { name: 'Link', exact: true });
      await expect(link).toBeVisible();
      await page.goto(origin + '/settings/security');
      await page.getByRole('button', { name: /Turn on 2FA/ }).click();
      const qr = page.getByRole('img', { name: 'QR code' });
      const secret = page.getByText('PREVIEWONLYNOTAREALSECRET', { exact: true });
      await expect(qr).toBeVisible();
      const a = await qr.boundingBox(), b = await secret.boundingBox();
      expect(Math.abs(a.x + a.width / 2 - b.x - b.width / 2)).toBeLessThan(35);
      await page.getByRole('region', { name: 'Two-step verification (2FA)' }).getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(qr).toHaveCount(0);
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
      await route.fulfill({ json: linked ? { ok: true } : { url: "https://example.test/authorized" } });
    });
    await page.route('https://example.test/authorized', route => route.fulfill({ body: 'Provider authorization' }));
    await page.goto(`${origin}/settings/connections`);
    const trigger = page.getByRole('button', { name: linked ? 'Unlink' : 'Link', exact: true });
    const popup = page.getByRole('dialog');
    const confirm = popup.getByRole('button', { name: linked ? 'Unlink' : 'Link', exact: true });
    const cancel = popup.getByRole('button', { name: 'Cancel', exact: true });
    await trigger.click();
    const input = popup.getByLabel('Enter your current password', { exact: true });
    await expect(input).toHaveAttribute('type', 'password');
    await expect(input).toHaveAttribute('autocomplete', 'current-password');
    await expect(confirm).toBeDisabled();
    await input.fill('Dummy-current-password');
    await expect(confirm).toBeEnabled();
    await input.clear();
    await expect(confirm).toBeDisabled();
    await cancel.click();
    await expect(popup).toHaveCount(0);
    expect(writes).toBe(0);
    await trigger.click();
    await input.fill('Dummy-current-password');
    await confirm.click();
    await expect.poll(() => writes).toBe(1);
    if (!linked) await expect(page).toHaveURL('https://example.test/authorized');
    else await expect(popup).toHaveCount(0);
  });
}

for (const locale of ['en', 'es']) {
  test(`profile language selector shows full names and saves codes in ${locale}`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('txwiki.lang', value), locale);
    await page.route('**/api/config', route => route.fulfill({ json: { site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }], languages: ['en', 'es'], languageCatalog: [], captcha: { enabled: false } } }));
    let saved;
    await page.route('**/api/profile', route => {
      if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); return route.fulfill({ json: { ok: true } }); }
      return route.fulfill({ json: {
        user: { id: 1, username: 'Reader', email: 'reader@example.test', roleName: 'Reader', twoFactorEnabled: false },
        profile: { fullName: '', preferredLanguage: 'es', avatar: '' }, connections: [],
      } });
    });
    await page.goto(`${origin}/settings/settings`);
    const select = page.getByRole('combobox', { name: locale === 'es' ? 'Idioma' : 'Language' });
    await expect(select).toHaveText('Español');
    await select.click();
    await expect(page.getByRole('option', { name: 'Español' })).toBeVisible();
    await page.getByRole('option', { name: 'English' }).click();
    await page.getByRole('button', { name: locale === 'es' ? 'Guardar' : 'Save', exact: true }).click();
    await expect.poll(() => saved?.preferredLanguage).toBe('en');
  });
}

test('saved site images are previewed and Delete clears the logo or restores the default favicon', async ({page})=>{
  const logo='/media/1111111111111111.png', uploaded='/media/2222222222222222.webp';
  const favicon='/media/site-favicon_abcdef123456.png', fallback='/assets/favicon.svg';
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAWMB7gGJRbMAAAAASUVORK5CYII=','base64');
  const config={
    site:{name:'Wiki',favicon,appearance:{logoLight:logo,logoDark:logo}},
    spaces:[{slug:'main',name:'Documentation'}],languages:['en'],captcha:{enabled:false},
  };
  let saved, uploads=0;
  await page.route('**/api/config',route=>route.fulfill({json:config}));
  await page.route('**/media/*',route=>route.fulfill({contentType:'image/png',body:png}));
  await page.route('**/api/admin/uploads',route=>{
    uploads++;
    return route.fulfill({status:201,json:{url:uploaded,mime:'image/webp'}});
  });
  await page.route('**/api/admin/settings',route=>{
    saved=route.request().postDataJSON();
    Object.assign(config.site,saved);
    return route.fulfill({json:{ok:true}});
  });
  await page.goto(origin+'/admin/personalization');
  const light=page.getByLabel('Light theme logo',{exact:true});
  const lightImage=page.getByRole('img',{name:'Light theme logo',exact:true});
  const faviconImage=page.getByRole('img',{name:'Favicon',exact:true});
  const save=page.getByRole('button',{name:'Save changes',exact:true});
  await expect(lightImage).toHaveAttribute('src',logo);
  await expect(faviconImage).toHaveAttribute('src',favicon);
  await light.setInputFiles({name:'new-logo.png',mimeType:'image/png',buffer:png});
  await expect(lightImage).toHaveAttribute('src',uploaded);
  expect(uploads).toBe(1);
  await save.click();
  await expect.poll(()=>saved?.appearance?.logoLight).toBe(uploaded);
  await page.reload();
  await expect(lightImage).toHaveAttribute('src',uploaded);
  await lightImage.locator('..').getByRole('button',{name:'Remove',exact:true}).click();
  await expect(lightImage).toHaveCount(0);
  await faviconImage.locator('..').getByRole('button',{name:'Remove',exact:true}).click();
  await expect(faviconImage).toHaveAttribute('src',fallback);
  await save.click();
  await expect.poll(()=>saved?.appearance?.logoLight).toBe('');
  expect(saved.favicon).toBe(fallback);
});
for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`recovery confirmation uses the compact labelled password prompt at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => localStorage.setItem('txwiki.theme', value), theme);
    await page.route('**/api/auth/me', route => route.fulfill({ json: {
      user: { id: 1, username: 'Reader', twoFactorEnabled: true }, csrfToken: 'test',
    } }));
    await page.route('**/api/profile', route => route.fulfill({ json: {
      user: { id: 1, username: 'Reader', roleName: 'Reader', twoFactorEnabled: true }, profile: { preferredLanguage: 'en', avatar: '' }, connections: [],
    } }));
    let writes = 0;
    await page.route('**/api/auth/two-factor/recovery', route => {
      writes++; expect(route.request().postDataJSON()).toEqual({ password: 'Dummy-current-password' });
      return route.fulfill({ json: { codes: ['DUMMY-RECOVERY-CODE'] } });
    });
    await page.goto(`${origin}/settings/security`);
    const regenerate = page.getByRole('button', { name: 'Regenerate', exact: true });
    const popup = page.getByRole('dialog'), input = popup.getByLabel('Enter your current password', { exact: true });
    const confirm = popup.getByRole('button', { name: 'Regenerate', exact: true });
    await regenerate.click();
    await expect(popup.getByRole('heading')).toHaveText('Regenerate backup codes');
    await expect(confirm).toBeDisabled();
    const box = await popup.boundingBox(), field = await input.boundingBox();
    expect(field.width).toBeLessThanOrEqual(320);
    expect(field.x - box.x).toBeGreaterThanOrEqual(20);
    await input.fill('Dummy-current-password');
    await expect(confirm).toBeEnabled();
    await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(writes).toBe(0);
    await regenerate.click();
    await input.fill('Dummy-current-password');
    await confirm.click();
    await expect(page.getByText('DUMMY-RECOVERY-CODE')).toBeVisible();
    expect(writes).toBe(1);
  });
}

test('Add connection configures both built-in and custom OAuth2 providers', async ({ page }) => {
  const providers = ['google', 'discord', 'github'].map((provider, i) => ({
    provider, name: ['Google', 'Discord', 'GitHub'][i],
    redirectUri: 'https://wiki.test/auth/oauth/' + provider + '/callback',
  }));
  let connections = [], customAllowed = true, submitted;
  await page.route('**/api/admin/connections', route => route.fulfill({ json: { providers, connections, customAllowed } }));
  await page.route('**/api/admin/connections/custom-example-ident', route => {
    submitted = route.request().postDataJSON();
    const { name, clientId, redirectUri, authorize, token, user, scope, subjectField, displayField, tokenAuth, logo, icon } = submitted;
    if(submitted.create)providers.push({ provider: 'custom-example-ident', name, redirectUri });
    connections = [{ provider: 'custom-example-ident', name, clientId, redirectUri,
      customConfig: { name, authorize, token, user, scope, subjectField, displayField, tokenAuth, logo, icon } }];
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(origin + '/admin/connections');
  const add = page.getByRole('button', { name: 'Add connection', exact: true });
  await expect(page.getByRole('button', { name: 'Add OAuth2 provider' })).toHaveCount(0);
  await add.click();
  const dropdown = page.getByRole('combobox', { name: 'Provider', exact: true });
  const slug = page.getByLabel('Slug', { exact: true });
  const callback = page.locator('form code');
  await expect(dropdown.locator('option')).toHaveText(['Google', 'Discord', 'GitHub', 'Custom OAuth2']);
  await expect(slug).toBeHidden();
  await dropdown.selectOption('discord');
  await expect(callback).toHaveText(providers[1].redirectUri);
  await dropdown.selectOption('custom');
  await page.getByLabel('Name *', { exact: true }).fill('Éxample Identity');
  await expect(slug).toHaveValue('example-ident');
  await expect(slug).not.toBeEditable();
  await expect(page.getByRole('heading', { name: 'Provider identity' })).toBeVisible();
  const identity = page.getByRole('heading', { name: 'Provider identity' }).locator('..');
  const oauth = page.getByRole('heading', { name: 'OAuth2 configuration' }).locator('..');
  await expect(identity.getByLabel('Client ID *', { exact: true })).toBeVisible();
  await expect(oauth.getByLabel('Authorization URL', { exact: true })).toBeVisible();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({width,height:900});
    const bounds = await oauth.boundingBox();
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(await oauth.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(Math.ceil(bounds.width));
  }
  const brandingType = page.getByRole('combobox', { name: 'Branding type', exact: true });
  await expect(brandingType.locator('option')).toHaveText(['Logo', 'Icon']);
  await expect(brandingType).toHaveValue('icon');
  const icon = page.getByRole('combobox', { name: /^Icon/ });
  await expect(icon).toBeVisible();
  await icon.selectOption('shield');
  await page.getByLabel('Client ID *', { exact: true }).fill('test-client');
  await page.getByLabel('Client Secret *', { exact: true }).fill('test-credential');
  await page.getByLabel('Authorization URL', { exact: true }).fill('https://identity.example.test/authorize');
  await page.getByLabel('Token URL', { exact: true }).fill('https://identity.example.test/token');
  await page.getByLabel('Identity URL', { exact: true }).fill('https://identity.example.test/user');
  const redirectUri = 'https://wiki.test/auth/oauth/custom-example-ident/callback';
  await expect(callback).toHaveText(redirectUri);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect.poll(() => submitted).toMatchObject({ name: 'Éxample Identity', clientId: 'test-client', redirectUri, icon: 'shield', create: true });
  await expect(dropdown).toHaveCount(0);
  await page.getByRole('row', { name: /Éxample Identity/ }).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(dropdown).toHaveValue('custom-example-ident');
  await expect(slug).toHaveValue('example-ident');
  await expect(slug).not.toBeEditable();
  await expect(page.getByLabel('Client Secret', { exact: true })).toHaveValue('');
  const logoUrl = '/media/providerlogo1234.png';
  await page.route('**/api/admin/uploads', route=>route.fulfill({status:201,json:{url:logoUrl}}));
  await page.getByLabel('Name *', { exact: true }).fill('Renamed Identity');
  await expect(slug).toHaveValue('example-ident');
  await expect(callback).toHaveText(redirectUri);
  await page.getByLabel('Branding type').selectOption('logo');
  await page.getByLabel('Logo', { exact: true }).setInputFiles({ name:'logo.png', mimeType:'image/png', buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=','base64') });
  await expect(page.locator('form img')).toHaveAttribute('src',logoUrl);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect.poll(() => submitted).toMatchObject({ name: 'Renamed Identity', redirectUri, logo: logoUrl, create: false });
  expect(submitted).not.toHaveProperty('icon');
  await expect(dropdown).toHaveCount(0);

  connections = providers;
  await page.reload();
  await add.click();
  await expect(dropdown.locator('option')).toHaveText(['Custom OAuth2']);
  await expect(slug).toBeVisible();

  customAllowed = false;
  connections = [];
  await page.reload();
  await add.click();
  await expect(dropdown.locator('option')).toHaveText(['Google', 'Discord', 'GitHub']);
});

test('admin connections render masked configuration and login lists configured providers', async ({ page }) => {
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
    connections: [{ provider: 'google', name: 'Google', clientId: 'public-client-id', redirectUri: 'https://wiki.test/auth/oauth/google/callback' }],
    providers: [{ provider: 'google', name: 'Google', redirectUri: 'https://wiki.test/auth/oauth/google/callback' }],
  } }));
  await page.goto(`${origin}/admin/connections`);
  const row = page.getByRole('row', { name: /Google/ });
  await expect(row.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('code')).toHaveText('https://wiki.test/auth/oauth/google/callback');
  await expect(page.getByLabel('Client ID *', { exact: true })).toHaveValue('public-client-id');
  await expect(page.getByLabel('Client Secret', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(row).toBeVisible();
  await page.route('**/api/auth/connections', route => route.fulfill({ json: { connections: [
    { provider: 'github', name: 'GitHub' },
    { provider: 'google', name: 'Google' },
    { provider: 'discord', name: 'Discord' },
    { provider: 'custom-acme', name: 'Acme Identity', logo: '/media/providerlogo1234.png' },
  ] } }));
  await page.addInitScript(() => localStorage.setItem('wiki-theme', 'dark'));
  await page.goto(`${origin}/login`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  for (const name of ['GitHub', 'Google', 'Discord']) await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
  await expect(page.getByRole('button', { name: /Acme Identity/ }).locator('img')).toHaveAttribute('src','/media/providerlogo1234.png');
  await page.getByRole('textbox', { name: 'Email or username' }).fill('reader@example.test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('password recovery, email verification and two-factor screens use the authentication card', async ({ page }) => {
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
  await page.route('**/api/auth/verify', route => route.fulfill({ json: { ok: true } }));
  await page.goto(`${origin}/reset`);
  await expect(page.getByRole('textbox', { name: /email/i })).toBeVisible();
  await page.goto(`${origin}/reset?token=reset-token`);
  await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Confirm password', { exact: true })).toBeVisible();
  await page.goto(`${origin}/verify?token=verify-token`);
  await expect(page.getByRole('heading', { name: /email verified/i })).toBeVisible();
  pendingTwoFactor = true;
  await page.goto(`${origin}/two-factor`);
  const digits = page.getByRole('group').getByRole('textbox');
  await expect(digits).toHaveCount(6);
  for (let index = 0; index < 6; index++) await digits.nth(index).fill(String(index + 1));
  const verification = page.waitForResponse(response => response.url().endsWith('/api/auth/two-factor/verify'));
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  const response = await verification;
  expect(response.status()).toBe(400);
  expect(response.request().postDataJSON()).toEqual({ code: '123456', recovery: false });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ['/login', '/register', '/reset', '/reset?token=reset-token', '/verify?token=verify-token', '/two-factor']) {
    pendingTwoFactor = url === '/two-factor';
    await page.goto(`${origin}${url}`);
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Switch to .* theme/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
});

test('layout applies announcements, reactions and multilingual footer links to the wiki', async ({ page }) => {
  const config = {
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en', 'es'], headerLinks: [],
  };
  await page.route('**/api/config', route => route.fulfill({ json: config }));
  await page.route('**/api/admin/settings', route => {
    config.site = { ...config.site, ...route.request().postDataJSON() };
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(origin + '/admin/layout');
  await page.getByRole('switch',{name:'Enable announcement'}).click();
  await page.getByRole('textbox',{name:/^Message/}).fill('Release available');
  await page.getByRole('combobox',{name:'Type',exact:true}).selectOption('success');
  await page.getByRole('switch',{name:'Reactions',exact:true}).click();
  await page.getByRole('switch',{name:'Page navigation',exact:true}).click();
  await page.getByRole('button', { name: 'Add link', exact: true }).click();
  await page.getByRole('textbox',{name:'URL *',exact:true}).fill('https://example.test/docs');
  const title=page.getByRole('textbox',{name:'Title',exact:true});
  const locale=page.getByRole('combobox',{name:'Link language'});
  await title.fill('Read the docs');
  await locale.selectOption('es');
  await title.fill('Leer la documentación');
  await locale.selectOption('en');
  await expect(title).toHaveValue('Read the docs');
  for (const [network, url] of [['X', 'https://x.com/example'], ['RSS', 'https://example.test/feed.xml']]) {
    await page.getByRole('button', { name: 'Add social link' }).click();
    await page.getByRole('combobox',{name:'Social network',exact:true}).last().selectOption(network);
    await page.getByRole('textbox',{name:'URL *',exact:true}).last().fill(url);
  }
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(page.getByText('Changes saved', { exact: true })).toBeVisible();
  expect(config.site.layout.links[0].titles.es).toBe('Leer la documentación');
  await page.goto(origin + '/home');
  const announcement = page.locator('.tx-announcement');
  await expect(announcement).toContainText('Release available');
  const footer = page.locator('footer');
  const docs = footer.getByRole('link', { name: 'Read the docs' });
  await expect(docs).toHaveAttribute('href', 'https://example.test/docs');
  for (const [network, url] of [['X', 'https://x.com/example'], ['RSS', 'https://example.test/feed.xml']]) {
    const socialLink = page.locator('footer').getByRole('link', { name: network, exact: true });
    await expect(socialLink).toHaveText('');
    await expect(socialLink).toHaveAttribute('href', url);
    const icon = socialLink.locator('span[aria-hidden="true"]');
    await expect.poll(() => icon.evaluate(node => getComputedStyle(node).maskImage)).toContain('data:image/svg+xml');
    await expect(icon).toBeVisible();
  }
  await expect(page.getByText('Was this page helpful?')).toHaveCount(0);
  await announcement.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(docs).toBeVisible();
  await expect(announcement).toHaveCount(0);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    const copyright = await footer.getByText(/©/).boundingBox();
    const usefulLink = await docs.boundingBox();
    expect(usefulLink.x + usefulLink.width).toBeLessThanOrEqual(width);
    if(width>320){
      expect(usefulLink.x).toBeGreaterThanOrEqual(copyright.x + copyright.width);
      expect(Math.abs(usefulLink.y - copyright.y)).toBeLessThan(8);
    }
  }
});

test('informational announcements use a soft tint of the primary color', async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'TxWiki', layout: { announcement: {
      enabled: true, style: 'info', message: 'Release available', url: 'https://example.test/docs', label: 'Read more',
    } } },
    spaces: [{ slug: 'main', name: 'Documentation' }], languages: ['en'],
  } }));
  await page.goto(origin + '/home');
  const announcement = page.locator('.tx-announcement[data-style="info"]');
  await expect(announcement).toBeVisible();
  const readPalette = () => announcement.evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const pixel = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    const luminance = color => pixel(color).map(channel => {
      const value = channel / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    }).reduce((total, value, index) => total + value * [.2126, .7152, .0722][index], 0);
    const banner = getComputedStyle(element);
    const background = banner.backgroundColor;
    const ink = banner.color;
    const backgroundLuminance = luminance(background);
    const inkLuminance = luminance(ink);
    const probe = document.createElement('div');
    probe.className = 'tx-announcement';
    element.after(probe);
    const differences = ['warning', 'success', 'danger'].map(style => {
      probe.style.backgroundColor = `var(--${style}-soft)`;
      return Math.abs(backgroundLuminance - luminance(getComputedStyle(probe).backgroundColor));
    });
    probe.remove();
    return {
      greatestDifference: Math.max(...differences),
      contrast: (Math.max(backgroundLuminance, inkLuminance) + .05) /
        (Math.min(backgroundLuminance, inkLuminance) + .05),
      linkMatches: getComputedStyle(element.querySelector('a')).color === ink,
      background: pixel(background),
      ink: pixel(ink),
    };
  });
  for (const isDark of [false, true]) {
    if (await page.locator('html').evaluate(html => html.classList.contains('dark')) !== isDark)
      await page.getByRole('button', { name: /Switch to .* theme/ }).click();
    const standard = await readPalette();
    expect(standard.greatestDifference).toBeLessThan(.05);
    expect(standard.contrast).toBeGreaterThanOrEqual(4.5);
    expect(standard.linkMatches).toBe(true);
  }
  await page.locator('html').evaluate(html => html.style.setProperty('--primary', '#7035a8'));
  const custom = await readPalette();
  expect(custom.greatestDifference).toBeLessThan(.05);
  expect(custom.contrast).toBeGreaterThanOrEqual(4.5);
  expect(custom.background[2]).toBeGreaterThan(custom.background[1]);
  expect(custom.ink[2]).toBeGreaterThan(custom.ink[1]);
});

test('Google Analytics loads only after consent on a public article', async ({ page }) => {
  const tag = 'G-TEST1234';
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'TxWiki', analytics: { enabled: true, measurementId: tag } }, spaces: [{ slug: 'main', name: 'Main' }], languages: ['en'],
  } }));
  let loads = 0;
  await page.route('https://www.googletagmanager.com/gtag/js?*', route => {
    loads++;
    return route.fulfill({ contentType: 'application/javascript', body: '' });
  });
  await page.goto(origin + '/home');
  const notice = page.getByRole('region', { name: 'Cookie notice' });
  await expect(notice).toBeVisible();
  expect(loads).toBe(0);
  await notice.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect.poll(() => loads).toBe(1);
  const events = await page.evaluate(() => window.dataLayer.map(event => Array.from(event)));
  expect(events).toContainEqual(['config', tag, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false }]);
  expect(events.find(event => event[1] === 'page_view')[2].page_location).toBe(origin + '/home');
});

test('statistics refreshes period totals and sorts workspace results', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  await page.route('**/api/admin/statistics?days=*', route => {
    const days = Number(new URL(route.request().url()).searchParams.get('days'));
    return route.fulfill({ json: {
      totals: { visitors: days, users: 10, pages: 5, published: 4, reactions: 3, views: 80, searches: 9, growth: 20, newUsers: 2, activeUsers: 5 },
      history: [{ day: '2026-12-11', visitors: days, views: 80, users: 10, publications: 1 }],
      moods: { happy: 2, sad: 1 }, pages: [{ id: 1, title: 'Guide', total: 20 }], best: [], worst: [],
      searches: [{ term: 'guide', total: 9, empty: 2 }], emptySearches: [{ term: 'other', total: 2, empty: 2 }],
      workspaces: [{ name: 'Main', pages: 3, published: 2, views: 70 }, { name: 'Alpha', pages: 2, published: 2, views: 10 }],
    } });
  });
  await page.goto(origin + '/admin/statistics');
  await expect(page.getByRole('navigation', { name: 'Administration' }).locator('a[href="/admin/statistics"]')).toHaveAttribute('aria-current', 'page');
  const visitors = page.locator('.admin-metrics').getByRole('article').filter({ hasText: 'Unique visitors' });
  await expect(visitors).toContainText('30');
  await page.getByRole('combobox', { name: 'Period' }).selectOption({ label: 'Last 7 days' });
  await expect(visitors).toContainText('7');
  const workspaces = page.locator('.admin-section').filter({ has: page.getByRole('heading', { name: 'Space performance', exact: true }) });
  const firstSpace = workspaces.getByRole('row').nth(1);
  await expect(firstSpace).toContainText('Alpha');
  await workspaces.getByRole('button', { name: 'Sort by views', exact: true }).click();
  await expect(firstSpace).toContainText('Main');
  const search = page.locator('.admin-section').filter({ has: page.getByRole('heading', { name: 'Searches', exact: true }) });
  const total = search.getByText('Total searches', { exact: true });
  const popular = search.getByRole('article').filter({ hasText: 'Popular searches' });
  const empty = search.getByRole('article').filter({ hasText: 'No results' });
  await expect(empty).toContainText('other');
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const totalBox = await total.boundingBox();
    const popularBox = await popular.boundingBox();
    const emptyBox = await empty.boundingBox();
    expect(popularBox.y - totalBox.y - totalBox.height).toBeGreaterThanOrEqual(12);
    if (width === 320) expect(emptyBox.y - popularBox.y - popularBox.height).toBeGreaterThanOrEqual(12);
    else expect(emptyBox.x - popularBox.x - popularBox.width).toBeGreaterThanOrEqual(12);
  }
});

test('Overview retries failed loads and preserves the cards on refresh failure', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  let revision = 0;
  const attempts = [];
  await page.route('**/api/admin/dashboard*', route => {
    attempts.push(new URL(route.request().url()).searchParams.get('check'));
    revision++;
    if (revision !== 2) return route.fulfill({ status: 500, json: { error: 'Dashboard unavailable' } });
    return route.fulfill({ json: { visibility: 'unknown', totals: { visitors: null, users: 3, pages: 2 } } });
  });
  await page.goto(origin + '/admin');
  const error = page.getByRole('alert');
  await expect(error).toHaveText('Dashboard unavailable');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const visitors = page.locator('.admin-metrics').getByRole('article').filter({ hasText: 'Unique visitors' });
  await expect(visitors).toContainText('—');
  await expect(error).toHaveCount(0);
  const refresh = page.getByRole('button', { name: 'Refresh status' });
  await refresh.click();
  await expect(error).toHaveText('Dashboard unavailable');
  await expect(refresh).toBeEnabled();
  await expect(visitors).toContainText('—');
  expect(attempts).toEqual([null, null, '1']);
});

test('admin home opens Overview with grouped navigation and site overview', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  await page.goto(`${origin}/admin`);
  await expect(page.locator('link[href*="/authentication"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText(/© \d{4} Teralth Wiki/);
  await expect(page.locator('.admin-brand')).toContainText('Teralth Wiki');
  await expect(page.locator('.admin-brand')).toBeVisible();
  expect((await page.locator('.admin-brand').boundingBox()).y).toBeLessThan(45);
  const navigation = page.getByRole('navigation', { name: 'Administration' });
  await expect(navigation.getByRole('heading')).toHaveCount(6);
  await expect(navigation.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'View site' })).toHaveAttribute('href', '/');
  await expect(page.locator('.admin-metrics').getByRole('article')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'System status' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Updates', exact: true })).toHaveCount(0);
});

for (const [theme, fill] of [['light', 'oklch(0.925 0 0)'], ['dark', 'oklch(0.27 0 0)']]) {
  test(`initial loading skeleton uses the ${theme} theme palette`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('txwiki.theme', value), theme);
    let unblock;
    const pending = new Promise(resolve => { unblock = resolve; });
    await page.route('**/api/pages**', async route => {
      await pending;
      await route.continue();
    });
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      const skeleton = page.getByRole('status').first();
      await expect(skeleton).toBeVisible();
      await expect(skeleton.locator('.tx-skel').first()).toHaveCSS('background-color', fill);
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^$/);
      await expect(page.getByRole('article')).toHaveCount(0);
    } finally {
      unblock();
    }
    await expect(page.getByRole('article')).toBeVisible();
  });
}

  test('users paginate in groups of 15 and controls still work on later pages', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
    const users = Array.from({ length: 166 }, (_, i) => ({
      id: i + 1, username: `User ${i + 1}`, email: `user${i + 1}@example.test`,
      role: 'user', verified_at: '2026-01-01',
    }));
    await page.route('**/api/admin/users', route => route.fulfill({
      json: { users, roles: [{ roleKey: 'user', name: 'User' }, { roleKey: 'editor', name: 'Editor' }] },
    }));
    let updated;
    await page.route('**/api/admin/users/*/role', route => {
      updated = { path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() };
      users[15].role = updated.body.roleKey;
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto(`${origin}/admin/pages`);
    await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Users', exact: true }).click();
    const pager = page.locator('.admin-pagination');
    const usersOnPage = page.getByRole('table').locator('tbody').getByRole('row');
    const jump = pager.getByRole('combobox', { name: 'Go to page' });
    await expect(usersOnPage).toHaveCount(15);
    await expect(pager.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await pager.getByRole('button', { name: 'Next' }).click();
    await expect(usersOnPage.first()).toContainText('User 16');
    await usersOnPage.first().getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('combobox', { name: 'Role', exact: true }).selectOption('editor');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(() => updated).toEqual({ path: '/api/admin/users/16/role', body: { roleKey: 'editor' } });
    await expect(usersOnPage.first()).toContainText('Editor');
    await jump.selectOption('12');
    await expect(usersOnPage).toHaveCount(1);
    await expect(pager.getByRole('button', { name: 'Next' })).toBeDisabled();
    await pager.getByRole('button', { name: 'Previous' }).click();
    await expect(usersOnPage).toHaveCount(15);
    await jump.selectOption('1');
    await expect(usersOnPage.first()).toContainText('User 1');
  });

test('spoiler editor creates, renames, preserves nested widgets through source mode and saves', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await clickEditorTool(page, 'Expandable');
  const spoiler = editor.locator('[data-editor-block="Desplegable"]');
  const title = spoiler.getByRole('textbox', { name: 'Title', exact: true });
  await title.fill('Reveal details');
  await title.fill('Renamed <spoiler>');
  const body = spoiler.getByRole('textbox', { name: 'Content', exact: true });
  await body.fill('Expandable body');
  await body.click();
  await clickEditorTool(page, 'Hint');
  const nested = spoiler.locator('[data-editor-block="Aviso"]');
  await nested.getByRole('textbox', { name: 'Title', exact: true }).fill('Nested callout');
  await spoiler.getByRole('textbox', { name: 'Content', exact: true }).first().click();
  await clickEditorTool(page, 'Code block');
  await spoiler.locator('[data-editor-block="Bloque de código"] [data-editor-field="Contenido"]').fill('Example');
  await clickEditorTool(page, 'Source code');
  const source = page.getByRole('dialog', { name: 'Source code', exact: true });
  await expect(source.getByRole('textbox', { name: 'Source code' })).toHaveValue(/Nested callout/);
  await source.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(nested).toHaveCount(1);
  const saved = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/admin/pages/home'));
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  const content = (await saved).postDataJSON().content.en;
  expect(content).toContain('Renamed &lt;spoiler&gt;');
  expect(content).toContain('Nested callout');
  expect(content).toContain('Example');
  expect(content).not.toMatch(/data-mce-|data-editor-field|data-edit-component/);
});

test('spoiler deletion removes only the chosen block', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await clickEditorTool(page, 'Expandable');
  const spoiler = editor.locator('[data-editor-block="Desplegable"]');
  await spoiler.getByRole('textbox', { name: 'Title', exact: true }).fill('Details');
  await spoiler.getByRole('button', { name: 'Edit component: Expandable' }).click();
  await page.getByRole('dialog', { name: 'Expandable' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(spoiler).toHaveCount(0);
  await expect(editor).toContainText('Documentation.');
});

test('native spoiler and code-file inputs stay inside their respective editor areas', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  const editor = await waitForClassicEditor(page);
  await clickEditorTool(page, 'Expandable');
  const spoiler = editor.locator('[data-editor-block="Desplegable"]');
  const title = spoiler.getByRole('textbox', { name: 'Title', exact: true });
  await title.fill('Title typed inline');
  await expect(title).toHaveText('Title typed inline');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const trailing = editor.locator(':scope > p').last();
  await trailing.click();
  await clickEditorTool(page, 'Code block');
  const code = editor.locator('[data-editor-block="Bloque de código"]');
  await code.getByRole('button', { name: 'Edit component: Code block' }).click();
  const dialog = page.getByRole('dialog', { name: 'Code block', exact: true });
  const field = dialog.getByRole('textbox', { name: 'File name', exact: true });
  await expect(field).toBeVisible();
  const box = await field.boundingBox();
  const panel = await dialog.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(panel.x);
  expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
});

for (const width of [1440, 390]) {
  test(`administration navigation and separate page editor at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages?space=main`);
    const navigation=page.getByRole('navigation', {name:'Administration'});
    const openMenu=()=>width<680?page.getByRole('button', {name:'Open menu'}).click():Promise.resolve();
    const edit=page.getByRole('row', {name:/Home/}).getByRole('link', {name:'Edit',exact:true});
    await expect(edit).toBeVisible();
    await openMenu();
    await expect(navigation.getByRole('link', {name:'Jobs',exact:true})).toBeVisible();
    await expect(page.getByRole('button', {name:/Switch space:/})).toHaveCount(0);
    await navigation.getByRole('link', {name:'Categories',exact:true}).click();
    await expect(page).toHaveURL(/\/admin\/categories\?space=main$/);
    await expect(page.getByRole('heading', {name:'Categories',exact:true,level:1})).toBeVisible();
    await openMenu();
    await expect(navigation.getByRole('link', {name:'Categories',exact:true})).toHaveAttribute('aria-current','page');
    await navigation.getByRole('link', {name:'Pages',exact:true}).click();
    await expect(page).toHaveURL(/\/admin\/pages\?space=main$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/categories\?space=main$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/admin\/pages\?space=main$/);
    await edit.click();
    await expect(page.getByRole('heading', {name:'Edit page',exact:true})).toBeVisible();
    await expect(edit).toHaveCount(0);
    const editor = await waitForClassicEditor(page);
    await expect(editor).toContainText('Getting started');
    await expect(page.locator('.wiki-editor-preview')).toHaveCount(0);
    await page.getByRole('textbox', {name:/^Title/}).fill('Updated');
    const savedRequest = page.waitForRequest(request => request.method()==='PUT' && request.url().includes('/api/admin/pages/'));
    await page.getByRole('button', {name:'Publish',exact:true}).click();
    await page.getByRole('alertdialog').getByRole('button', {name:'Publish',exact:true}).click();
    expect((await savedRequest).postDataJSON().titles.en).toBe('Updated');
    await expect(editor).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
test('admin section URL opens the requested tab without a main-space query', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  await page.route('**/api/admin/users', route => route.fulfill({ json: { users: [], roles: [] } }));
  await page.goto(`${origin}/admin/users`);
  await expect(page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Users', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Registered users', exact: true })).toBeVisible();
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
  await page.goto(`${origin}/admin/logs`);
  const rows=page.getByRole('table').locator('tbody').getByRole('row');
  const pagination=page.locator('.admin-pagination');
  await expect(page.getByRole('columnheader', { name: 'ID', exact:true })).toBeVisible();
  await expect(rows).toHaveCount(10);
  await expect(pagination).toContainText('12');
  await pagination.getByRole('button', { name: 'Next' }).click();
  await expect.poll(() => requests.at(-1)?.page).toBe(2);
  await expect(rows.first()).toContainText('Admin 2');
  const search = page.getByRole('searchbox', { name: 'Search' });
  await search.fill('admin');
  expect(requests).toEqual([{page:1,search:''},{page:2,search:''}]);
  await expect(rows).toHaveCount(10);
  await page.getByRole('button', { name: 'Search', exact:true }).click();
  await expect.poll(() => requests.at(-1)).toEqual({ page: 1, search: 'admin' });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('captcha.enabled');
  await expect(rows.first()).toContainText('Cloudflare Turnstile');
});

test('Jobs is available beside Logs to roles with logs.view', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
  await page.route('**/api/auth/me', route => route.fulfill({
    json: { user: { username: 'Editor', permissions: ['admin.view', 'pages.create_edit', 'logs.view'] }, csrfToken: 'test' },
  }));
  await page.route('**/api/admin/jobs**', route => route.fulfill({ json: {
    jobs: [{ id: 123, status: 'queued', category: 'SMTP', action: 'Send email', createdAt: '2026-11-23T10:00:00Z', errorCode: null }],
    page: 1, total: 1, totalPages: 1, timeZone: 'America/Guayaquil',
  } }));
  await page.goto(`${origin}/admin/pages`);
  const navigation = page.getByRole('navigation', { name: 'Administration' });
  await expect(navigation.getByRole('link', { name: 'Logs', exact: true })).toBeVisible();
  await navigation.getByRole('link', { name: 'Jobs', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/jobs$/);
  await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible();
  const job = page.getByRole('row', { name: /Send email/ });
  await expect(job).toContainText('123');
  await expect(job).toContainText('SMTP');
  await expect(job).toContainText('Queued');
  await expect(job.getByRole('button')).toHaveCount(0);
});

test('administration navigation respects permissions', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('txwiki.admin.lang', 'en'));
    await page.route('**/api/auth/me', route => route.fulfill({
      json: { user: { username: 'Editor', permissions: ['admin.view', 'pages.create_edit'] }, csrfToken: 'test' },
    }));
    await page.goto(`${origin}/admin/pages`);
    const navigation = page.getByRole('navigation', { name: 'Administration' });
    await expect(navigation.getByRole('link')).toHaveCount(3);
    await expect(navigation.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Pages', exact: true })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Jobs', exact: true })).toHaveCount(0);
    await expect(navigation.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
});

test('general settings and languages retain their existing controls', async ({ page }) => {
  await page.route('**/api/admin/site-access', route => route.fulfill({ json: { mode: 'public' } }));
  await page.route('**/api/admin/languages', route => route.fulfill({ json: { languages: [{ code: 'en', name: 'English', enabled: true, fallback: true }] } }));
  await page.goto(`${origin}/admin/pages`);
  const navigation = page.getByRole('navigation', { name: 'Administration' });
  await navigation.getByRole('link', { name: 'General', exact: true }).click();
  const zone = page.getByRole('combobox', { name: 'Time zone' });
  await expect(zone).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Visibility' })).toBeEnabled();
  await expect(page.locator('section').filter({ has: zone }).getByRole('button', { name: 'Save changes' })).toBeVisible();
  await navigation.getByRole('link', { name: 'Languages', exact: true }).click();
  await page.getByRole('button', { name: 'Add language' }).click();
  await expect(page.getByRole('textbox', { name: /Language code/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
});

test('administration navigation and profile controls stay in the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`${origin}/admin`);
  const sidebar = page.locator('.admin-sidebar');
  const navigation = sidebar.getByRole('navigation', { name: 'Administration' });
  await expect(navigation.getByRole('heading', { name: 'Appearance' })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Personalization' })).toBeVisible();
  const account = sidebar.getByRole('button', { name: /Admin Person/, includeHidden: true });
  await account.click();
  const actions = page.getByRole('menu');
  for (const name of ['Settings', 'Administration', 'View profile', 'Sign out']) {
    await expect(actions.getByRole('menuitem', { name, exact: true })).toBeVisible();
  }
  const bounds = await actions.boundingBox();
  const trigger = await account.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThan(trigger.y);
  await page.screenshot({ path: test.info().outputPath('overview-profile.png') });
  await actions.getByRole('menuitem', { name: 'View profile' }).focus();
  await page.keyboard.press('Escape');
  await expect(actions).toBeHidden();
  await expect(account).toBeFocused();
  const content = navigation.locator('.admin-nav-group').filter({ has: page.getByRole('heading', { name: 'Content', exact: true }) });
  await expect(content.getByRole('link')).toHaveText(['Site spaces', 'Pages', 'Categories']);
  const analytics = navigation.locator('.admin-nav-group').filter({ has: page.getByRole('heading', { name: 'Analytics', exact: true }) });
  await expect(analytics.getByRole('link', { name: 'Statistics' })).toBeVisible();
});

test('Layout cards and profile menu fit at 320px in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.addInitScript(() => localStorage.setItem('txwiki.theme', 'dark'));
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en', 'es'], languageCatalog: [], captcha: { enabled: false },
  } }));
  await page.goto(`${origin}/admin/layout`);
  const content = page.getByRole('main');
  const navigation = content.getByRole('link', { name: 'Navigation', exact: true });
  await expect(navigation).toBeVisible();
  const first = await navigation.boundingBox();
  const second = await content.locator('a[href="/admin/support-card"]').boundingBox();
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(12);
  expect(first.x + first.width).toBeLessThanOrEqual(320);
  await page.screenshot({ path: test.info().outputPath('layout-mobile.png') });
  const toggle = page.getByRole('button', { name: 'Light theme' });
  await toggle.click();
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await page.getByRole('button', { name: 'Open menu' }).click();
  const sidebar = page.getByRole('dialog', { name: 'Administration' });
  const brand = sidebar.locator('.admin-brand');
  const mark = await brand.locator('.admin-brand-mark').boundingBox();
  const siteTitle = await brand.locator('strong').boundingBox();
  expect(siteTitle.x).toBeGreaterThan(mark.x + mark.width);
  expect(siteTitle.y).toBeLessThan(mark.y + mark.height);
  await sidebar.getByRole('button', { name: /Admin Person/ }).click();
  const logout = page.getByRole('menuitem', { name: 'Sign out' });
  await expect(logout).toBeInViewport();
  await logout.click({ trial: true });
  await page.screenshot({ path: test.info().outputPath('profile-mobile-light.png') });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(sidebar).toHaveCount(0);
  const language = page.getByRole('button', { name: 'Language' });
  await language.click();
  const spanish = page.getByRole('menuitem', { name: 'Español' });
  await expect(spanish).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(language).toBeFocused();
  await expect(spanish).toBeHidden();
  await language.click();
  await spanish.click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('txwiki.admin.lang'))).toBe('es');
  await expect(page.getByRole('heading', { name: 'Diseño', exact: true, level: 1 })).toBeVisible();
});

test('the public password prompt fits a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.route(origin + '/', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('<html ', '<html data-site-access="password" ');
    await route.fulfill({ response, status: 403, body });
  });
  await page.goto(origin);
  const prompt = page.getByRole('main');
  await expect(prompt.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Continue' })).toBeDisabled();
  expect(await prompt.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: test.info().outputPath('password-prompt-mobile.png') });
});

for (const permission of ['settings.identity', 'settings.support', 'settings.seo']) {
  test(`general settings exposes only ${permission} to a limited role`, async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({
      json: { user: { username: 'Editor', permissions: ['admin.view', permission] }, csrfToken: 'test' },
    }));
    await page.route('**/api/admin/site-access', route => route.fulfill({ json: { mode: 'public' } }));
    let submitted;
    await page.route('**/api/admin/settings', route => {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { ok: true } });
    });
    const options = {
      'settings.identity': { route: 'personalization', field: 'Primary color', value: '#31605d' },
      'settings.support': { route: 'support-card', field: 'Title', value: 'Support' },
      'settings.seo': { route: 'seo', field: 'Site description', value: 'Description' },
    };
    for (const [required, { route, field, value }] of Object.entries(options)) {
      await page.goto(`${origin}/admin/${route}`);
      const input = page.getByRole('textbox', { name: field, exact: true });
      if (required !== permission) {
        await expect(page.getByRole('alert')).toContainText('You do not have permission');
        await expect(input).toHaveCount(0);
      } else {
        await input.fill(value);
        await page.getByRole('button', { name: 'Save changes', exact: true }).click();
        await expect(page.getByText('Changes saved', { exact: true })).toBeVisible();
      }
    }
    await expect.poll(() => submitted).toBeTruthy();
    expect(Boolean(submitted.support)).toBe(permission === 'settings.support');
    expect(Boolean(submitted.seo)).toBe(permission === 'settings.seo');
  });
}

test('role editor shows current permissions and preserves selection on save', async ({ page }) => {
  const roles = [
    { roleKey: 'administrator', name: 'Administrator', color: '#5865f2', permissions: ['admin.view','settings.identity','settings.support','settings.seo','logs.view','languages.edit'], isSystem: true },
    { roleKey: 'user', name: 'User', color: '#64748b', permissions: [], isSystem: true },
    { roleKey: 'editor', name: 'Editor', color: '#64748b', permissions: ['admin.view', 'settings.identity'], isSystem: false },
  ];
  await page.route('**/api/admin/roles', route => route.request().method() === 'GET'
    ? route.fulfill({ json: { roles } }) : route.fulfill({ json: { ok: true } }));
  await page.goto(`${origin}/admin/roles`);
  const list = page.getByRole('main').locator('section');
  await list.getByText('Editor', { exact: true }).locator('..').getByRole('button', { name: 'Edit' }).click();
  const option = name => list.getByRole('switch', { name, exact: true });
  await expect(option('logs.view')).toBeVisible();
  await expect(option('languages.edit')).toBeVisible();
  await expect(option('settings.identity')).toBeChecked();
  await option('settings.support').click();
  await option('settings.seo').click();
  await expect(list.getByRole('switch', { name: /smtp/i })).toHaveCount(0);
  const save = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/admin/roles'));
  await list.getByRole('button', { name: 'Save changes' }).click();
  const saved = (await save).postDataJSON().roles.find(role => role.roleKey === 'editor');
  expect(saved.permissions).toEqual(expect.arrayContaining(['admin.view', 'settings.identity', 'settings.support', 'settings.seo']));
});

test('SMTP and CAPTCHA settings keep their controls after grouping', async ({ page }) => {
  await page.route('**/api/admin/smtp', route => route.fulfill({ json: { smtp: {
    enabled: true, host: 'smtp.example.com', port: 587, user: 'user', from: 'user@example.com',
    secure: false, passwordConfigured: true,
  } } }));
  await page.route('**/api/admin/smtp/messages', route => route.fulfill({ json: { messages: [] } }));
  await page.route('**/api/admin/captcha', route => route.fulfill({ json: { captcha: {
    enabled: false, provider: 'recaptcha', variant: 'v3', siteKey: '', secretConfigured: false, minScore: 0.5,
  } } }));
  await page.goto(`${origin}/admin/smtp`);
  await expect(page.getByRole('textbox', { name: /^Server/ })).toHaveValue('smtp.example.com');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
  await expect(page.getByRole('textbox', { name: 'Recipient' })).toBeVisible();
  await page.goto(`${origin}/admin/captcha`);
  const provider = page.getByRole('combobox', { name: 'Provider' });
  const score = page.getByRole('spinbutton', { name: /Minimum score/ });
  await expect(provider).toBeHidden();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await page.getByRole('switch', { name: 'Enable captcha' }).click();
  await expect(page.getByRole('textbox', { name: 'Public key' })).toBeVisible();
  await expect(score).toBeVisible();
  await provider.selectOption('hcaptcha');
  await expect(score).toBeHidden();
});

async function beginInstaller(page) {
  await page.route('**/api/setup/status', route => route.fulfill({ json: { setupRequired: true, host: '127.0.0.1', port: 3000, environment: 'development' } }));
  await page.route('**/api/setup/authorize', route => route.fulfill({ json: { ok: true } }));
  await page.route('**/api/setup/test-db', route => route.fulfill({ json: { ok: true } }));
  await page.goto(origin + '/installer');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}
async function reachInstallerDatabase(page) {
  await beginInstaller(page);
  await page.getByLabel('Setup key (setup.key)', { exact: true }).fill('playwright-test-setup-key');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/installer\/2$/);
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
}
for (const width of [1440, 390]) {
  test(`installer puts Setup Key before database configuration and switches engine fields at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await reachInstallerDatabase(page);
    await expect(page.getByRole('heading', { name: 'Target database', exact: true })).toBeVisible();
    await expect(page.getByLabel('MySQL host', { exact: true })).toBeVisible();
    await page.getByRole('radio', { name: /SQLite/ }).check();
    await expect(page.getByLabel('File name', { exact: true })).toBeVisible();
    await expect(page.getByLabel('MySQL host', { exact: true })).toHaveCount(0);
    await page.getByRole('radio', { name: /MySQL/ }).check();
    await expect(page.getByLabel('MySQL host', { exact: true })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Require SSL/TLS for MySQL', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Español', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Base de datos destino', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
test('installer body copy and helper text stay legible', async ({ page }) => {
  await beginInstaller(page);
  const sizes = await page.getByLabel('Setup key (setup.key)', { exact: true }).evaluate(input => {
    const helper = document.getElementById(input.getAttribute('aria-describedby').split(' ')[0]);
    const label = document.querySelector('label[for="' + CSS.escape(input.id) + '"]');
    return [document.body, helper, label].map(element => parseFloat(getComputedStyle(element).fontSize));
  });
  expect(sizes[0]).toBeGreaterThanOrEqual(14); expect(sizes[1]).toBeGreaterThanOrEqual(12); expect(sizes[2]).toBeGreaterThanOrEqual(12);
});
for (const width of [1440, 390]) {
  test(`installer groups website fields and upload controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await reachInstallerDatabase(page);
    await page.getByRole('radio', { name: /SQLite/ }).check();
    await page.getByRole('button', { name: 'Test connection', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const smtp = page.getByRole('switch', { name: 'Enable SMTP', exact: true });
    if (await smtp.isChecked()) await smtp.uncheck();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const identity = page.getByRole('group', { name: 'Site images', exact: true });
    await expect(identity).toBeVisible();
    await expect(identity.locator('input[type=file]')).toHaveCount(2);
    await expect(page.getByRole('group', { name: 'Address and server', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

for (const width of [1440, 390]) {
  test(`identity uploads are consistent and grouped at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(()=>localStorage.setItem('txwiki.theme','dark'));
    await page.goto(origin+'/admin/personalization');
    await expect(page.getByRole('textbox',{name:/^Site name/})).toBeVisible();
    const light=page.getByLabel('Light theme logo',{exact:true});
    const dark=page.getByLabel('Dark theme logo',{exact:true});
    const favicon=page.getByLabel('Favicon',{exact:true});
    for(const picker of [light,dark,favicon])await expect(picker).toHaveAttribute('type','file');
    const first=await light.boundingBox(), second=await dark.boundingBox();
    if(width>700)expect(Math.abs(first.y-second.y)).toBeLessThan(2);
    else expect(second.y).toBeGreaterThan(first.y);
    const style=locator=>locator.evaluate(node=>{
      const style=getComputedStyle(node);
      return [style.borderStyle,style.backgroundColor,style.padding];
    });
    expect(await style(light)).toEqual(await style(favicon));
    await page.getByRole('button',{name:'Light theme',exact:true}).click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
    expect(await style(light)).toEqual(await style(favicon));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`support card shares the settings switch and public colors at ${width}px in ${theme}`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(value=>localStorage.setItem('txwiki.theme',value),theme);
    const config={
      site:{name:'Wiki',supportUrl:'https://support.example.test/',support:{enabled:true,translations:{en:{title:'Support desk',description:'Help with the wiki',button:'Contact'}}}},
      spaces:[{slug:'main',name:'Documentation'}],languages:['en','es'],captcha:{enabled:false},
    };
    let saved;
    await page.route('**/api/config',route=>route.fulfill({json:config}));
    await page.route('**/api/admin/settings',route=>{
      saved=route.request().postDataJSON().support;
      config.site.support=saved;
      return route.fulfill({json:{ok:true}});
    });
    await page.route('**/api/admin/captcha',route=>route.fulfill({json:{captcha:{enabled:true,provider:'recaptcha',variant:'v3',siteKey:'example-key',minScore:.5}}}));
    await page.goto(origin+'/admin/captcha');
    const shape=locator=>locator.evaluate(node=>{
      const style=getComputedStyle(node);
      return [style.width,style.height,style.borderRadius,style.backgroundColor];
    });
    const captcha=page.getByRole('switch',{name:'Enable captcha'});
    await expect(captcha).toBeChecked();
    const checked=await shape(captcha);
    await page.goto(origin+'/admin/support-card');
    const toggle=page.getByRole('switch',{name:'Show support block'});
    const title=page.getByRole('textbox',{name:'Title',exact:true});
    const save=page.getByRole('button',{name:'Save changes',exact:true});
    const preview=page.getByRole('region',{name:'Support desk',exact:true});
    await expect(toggle).toBeChecked();
    expect(await shape(toggle)).toEqual(checked);
    await expect(preview).toBeVisible();
    await toggle.click();
    await expect(title).toHaveCount(0);
    await save.click();
    await expect.poll(()=>saved?.enabled).toBe(false);
    await toggle.click();
    await expect(title).toHaveValue('Support desk');
    for(const [label,value] of [['Block color','#112233'],['Card end color','#445566'],['Button color','#334455'],['Button end color','#556677']]){
      await page.getByRole('textbox',{name:label,exact:true}).fill(value);
    }
    const colors=locator=>locator.evaluate(node=>{
      const card=getComputedStyle(node), action=getComputedStyle(node.querySelector('a, span'));
      return [card.backgroundImage,card.color,action.backgroundImage,action.color];
    });
    await expect(preview).toHaveCSS('background-image',/linear-gradient/);
    const previewColors=await colors(preview);
    await save.click();
    await expect.poll(()=>saved?.buttonBackgroundEnd).toBe('#556677');
    await page.goto(origin+'/home');
    if(width<768)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    const card=page.getByRole('region',{name:'Support desk',exact:true});
    await expect(card.getByRole('link',{name:'Contact'})).toHaveAttribute('href','https://support.example.test/');
    await expect.poll(()=>colors(card)).toEqual(previewColors);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
test('support translations and SEO settings are saved and applied', async ({page})=>{
  const config={
    site:{name:'Wiki',sidebarLabel:'Documentation',supportUrl:'https://support.example.test/'},
    spaces:[{slug:'main',name:'Documentation'}],languages:['en','es'],captcha:{enabled:false},
  };
  const writes=[];
  await page.route('**/api/config',route=>route.fulfill({json:config}));
  await page.route('**/api/admin/settings',route=>{
    const values=route.request().postDataJSON();
    writes.push(values);
    Object.assign(config.site,values);
    return route.fulfill({json:{ok:true}});
  });
  const save=page.getByRole('button',{name:'Save changes',exact:true});
  await page.goto(origin+'/admin/personalization');
  await expect(page.getByLabel('Favicon',{exact:true})).toHaveAttribute('type','file');
  await page.getByRole('textbox',{name:/^Site name/}).fill('Example');
  await save.click();
  await expect.poll(()=>writes.at(-1)?.name).toBe('Example');

  await page.goto(origin+'/admin/layout');
  await page.getByRole('textbox',{name:'Footer text',exact:true}).fill('Footer label');
  await save.click();
  await expect.poll(()=>writes.at(-1)?.sidebarLabel).toBe('Footer label');

  await page.goto(origin+'/admin/seo');
  await page.getByRole('textbox',{name:'Site description',exact:true}).fill('Site description');
  await page.getByRole('textbox',{name:'Canonical URL',exact:true}).fill('https://example.test/docs');
  await page.getByRole('switch',{name:/^Allow indexing/}).click();
  await save.click();
  await expect.poll(()=>writes.at(-1)?.seo).toMatchObject({description:'Site description',canonicalBase:'https://example.test/docs',indexable:false});

  await page.goto(origin+'/admin/support-card');
  const language=page.getByRole('combobox',{name:'Language',exact:true});
  const title=page.getByRole('textbox',{name:'Title',exact:true});
  await title.fill('Help');
  await language.selectOption('es');
  await title.fill('Ayuda');
  await page.getByRole('textbox',{name:'Description',exact:true}).fill('Estamos aquí');
  await expect(page.getByRole('region',{name:'Ayuda'})).toContainText('Estamos aquí');
  await language.selectOption('en');
  await expect(title).toHaveValue('Help');
  await page.getByRole('textbox',{name:'Block color',exact:true}).fill('#112233');
  await page.getByRole('textbox',{name:'Card end color',exact:true}).fill('#445566');
  await save.click();
  await expect.poll(()=>writes.at(-1)?.support?.translations?.es?.title).toBe('Ayuda');
  await page.goto(origin+'/home');
  await expect(page.getByRole('contentinfo')).toContainText('Footer label');
  await expect(page.getByRole('contentinfo')).toContainText('Example');
  await expect(page.getByRole('region',{name:'Help',exact:true})).toHaveCSS('background-image',/linear-gradient/);
});
for (const width of [1440, 390]) {
  test(`support preview adapts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('txwiki.theme','dark'));
    await page.goto(`${origin}/admin/support-card`);
    await page.getByRole('textbox',{name:'Title',exact:true}).fill('Support preview');
    const card=page.getByRole('region',{name:'Support preview',exact:true});
    await expect(card).toBeVisible();
    const fields=page.getByRole('textbox',{name:'Button end color',exact:true});
    const form=await fields.boundingBox(), preview=await card.boundingBox();
    expect(preview.y).toBeGreaterThanOrEqual(form.y + form.height);
    expect(preview.x + preview.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('button',{name:'Light theme',exact:true}).click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
    await expect(card).toBeVisible();
  });
}

test('light theme keeps the administration and editor usable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('txwiki.theme','dark'));
  await page.goto(origin + '/admin/pages?space=main');
  const sidebar = page.locator('.admin-sidebar');
  const color = await sidebar.evaluate(element => getComputedStyle(element).backgroundColor);
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  await expect.poll(() => sidebar.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(color);
  await sidebar.getByRole('button', { name: /Admin Person/ }).click();
  await expect(page.getByRole('menuitem', { name: 'View profile' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Create page', exact: true }).click();
  await waitForClassicEditor(page);
  await expect(page.getByRole('button', { name: 'Save draft', exact: true })).toBeEnabled();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('row', { name: /Home/ })).toBeVisible();
});

test('editor back confirms unsaved changes and creation keeps its fields', async ({ page }) => {
  await page.goto(origin + '/admin/pages?space=main');
  await page.getByRole('link', { name: 'Create page', exact: true }).click();
  await waitForClassicEditor(page);
  const heading=page.getByRole('heading', { name: 'Create page', exact: true });
  await expect(heading).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Page settings', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Icon', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Language', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Page type', exact: true })).toBeVisible();
  const title=page.getByRole('textbox', { name: /^Title/ });
  await title.fill('Draft example');
  const cancel=page.getByRole('link', { name: 'Cancel', exact: true });
  const dialog=page.getByRole('alertdialog', { name: 'Leave without saving?' });
  await cancel.click();
  await dialog.getByRole('button', { name: 'Continue editing' }).click();
  await expect(title).toHaveValue('Draft example');
  await cancel.click();
  await dialog.getByRole('button', { name: 'Leave without saving', exact: true }).click();
  await expect(page.getByRole('row', { name: /Home/ })).toBeVisible();
});
test('administrators can create a local user from its own page and cancel without saving', async ({ page }) => {
  const roles = [{ roleKey: 'user', name: 'User' }, { roleKey: 'editor', name: 'Editor' }];
  const users = [];
  const requests = [];
  await page.route('**/api/admin/users/creation-options', route => route.fulfill({ json: { roles, canEnableUser: true } }));
  await page.route('**/api/admin/users', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      requests.push(body);
      users.push({ id: 2, username: body.username, email: body.email, role: body.roleKey, verified_at: '2026-12-10' });
      await route.fulfill({ status: 201, json: { id: 2, enabled: body.enableUser } });
    } else await route.fulfill({ json: { roles, users } });
  });
  await page.goto(origin + '/admin/users');
  await page.getByRole('link', { name: 'Add user' }).click();
  await expect(page).toHaveURL(/\/admin\/users\/new$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Add user' })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  expect(requests).toHaveLength(0);
  await page.getByRole('link', { name: 'Add user' }).click();
  const form = page.getByRole('main').locator('form');
  await form.getByRole('button', { name: 'Create user' }).click();
  expect(requests).toHaveLength(0);
  await form.getByLabel('Username').fill('wiki-editor');
  await form.getByRole('textbox', {name:/^Email/}).fill('editor@example.test');
  await form.getByRole('button', { name: 'Generate', exact:true }).click();
  expect(requests).toHaveLength(0);
  await expect(form.getByLabel(/^Password/)).toHaveValue(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[!?]).{24}$/);
  const change = form.getByRole('switch', { name: 'Require password change on first sign-in' });
  await expect(change).toBeChecked();
  await change.click();
  await form.getByRole('combobox', { name: 'Role', exact:true }).selectOption('editor');
  const activation = form.getByRole('switch', { name: 'User enabled' });
  await expect(activation).not.toBeChecked();
  await expect(form.getByText('Email approval is required.')).toBeVisible();
  await activation.click();
  await expect(activation).toBeChecked();
  await expect(form.getByText('Email approval is required.')).toHaveCount(0);
  await form.getByRole('button', { name: 'Create user' }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByText('wiki-editor', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ username: 'wiki-editor', fullName: '', roleKey: 'editor', mustChangePassword: false, enableUser: true });
});
