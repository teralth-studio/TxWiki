const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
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
await page.goto(origin+'/admin/dashboard');await expect(page).toHaveURL(origin+'/admin');await page.locator('[data-tab="pages"]').click();await page.locator('.edit-page').click();await expect(page).toHaveURL(origin+'/admin/pages/edit/1?space=main');await page.reload();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#editTitle')).toHaveValue('Home');await page.locator('#editTitle').fill('Unsaved title');await page.locator('#cancelEditor').click();const dialog=page.locator('dialog.tx-dialog');await expect(dialog).toBeVisible();await dialog.locator('.dialog-cancel').click();await expect(page.locator('#editTitle')).toHaveValue('Unsaved title');await page.locator('#cancelEditor').click();await dialog.locator('.dialog-confirm').click();await expect(page).toHaveURL(origin+'/admin/pages?space=main');await expect(page.locator('#pageRows')).toBeVisible();await page.goto(origin+'/admin/pages?space=main');await page.locator('#newPage').click();await expect(page).toHaveURL(origin+'/admin/pages/new?space=main');await page.reload();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#editTitle')).toHaveValue('');await page.goto(origin+'/admin/pages/edit/999?space=main');await expect(page.locator('#editTitle')).toHaveCount(0);await expect(page.locator('.Toastify__toast')).toBeVisible();
});

test('editor block controls insert between blocks and filter contextual actions', async ({ page }) => {
  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();
  await expect(page.locator('#savePage')).toBeEnabled();
  await page.evaluate(() => {
    window.tinymce.get('editContent').setContent('<p>First paragraph</p><p>Second paragraph</p>');
  });
  const editor = page.locator('#editContent');
  await editor.getByText('Second paragraph').hover({ position: { x: 10, y: 1 } });
  await expect(page.locator('.wiki-block-insert:visible')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Move or edit block' })).toBeHidden();
  await page.getByRole('button', { name: 'Insert block before' }).click();
  const insert = page.getByRole('dialog', { name: 'Insert block…' });
  await insert.getByRole('searchbox').fill('Heading 2');
  await insert.getByRole('button', { name: 'Heading 2', exact: true }).click();
  await expect(editor.locator(':scope > p + h2 + p')).toHaveText('Second paragraph');

  await editor.getByText('Second paragraph').hover();
  await expect(page.locator('.wiki-block-insert:visible')).toHaveCount(1);
  await page.getByRole('button', { name: 'Move or edit block' }).click();
  const options = page.getByRole('dialog', { name: 'Edit block…' });
  await options.getByRole('searchbox').fill('Duplicate');
  await expect(options.getByRole('button')).toHaveCount(1);
  await options.getByRole('button', { name: 'Duplicate' }).click();
  await expect(editor.getByText('Second paragraph')).toHaveCount(2);
  const first = editor.getByText('First paragraph', { exact: true });
  const last = editor.getByText('Second paragraph', { exact: true }).last();
  await last.hover();
  const handle = page.getByRole('button', { name: 'Move or edit block' });
  await expect(handle).toBeVisible();
  const dragFrom = await handle.boundingBox();
  const dropBefore = await first.boundingBox();
  await page.mouse.move(dragFrom.x + dragFrom.width / 2, dragFrom.y + dragFrom.height / 2);
  await page.mouse.down();
  await page.mouse.move(dropBefore.x + 10, dropBefore.y + 2, { steps: 10 });
  await page.mouse.up();
  await expect(editor.locator(':scope > p').first()).toHaveText('Second paragraph');
  await expect(editor.locator('.wiki-block-handle, .wiki-block-palette')).toHaveCount(0);
});

test('an empty editor line exposes only the insertion button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(origin + '/admin/pages/new?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  await page.locator('#editContent p').click();
  await expect(page.locator('.wiki-block-handle:visible')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Move or edit block' })).toBeHidden();
  await page.getByRole('button', { name: 'Insert block', exact: true }).click();
  const palette = page.getByRole('dialog', { name: 'Insert block…' });
  await palette.getByRole('searchbox').fill('undo');
  await expect(palette.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('single-editor-palette.png') });
});

test('block palette inserts quickstarts and provider links', async ({ page }) => {
  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();
  await expect(page.locator('#savePage')).toBeEnabled();
  const editor = page.locator('#editContent');
  await editor.getByText('Documentation.', { exact: true }).click();
  const add = page.getByRole('button', { name: 'Insert block', exact: true });
  await add.click();
  const insert = page.getByRole('dialog', { name: 'Insert block…' });
  await insert.getByRole('searchbox').fill('/api-reference');
  await insert.getByRole('button', { name: /API reference/ }).click();
  await expect(editor.locator('table')).toContainText('/api/example');
  await expect(editor.locator('.wiki-tabs > .wiki-tab')).toHaveCount(2);

  await editor.getByText('Documentation.', { exact: true }).click();
  await add.click();
  await insert.getByRole('searchbox').fill('Jira');
  await insert.getByRole('button', { name: /Jira/ }).click();
  const provider = page.locator('.tox-dialog');
  await provider.getByRole('textbox', { name: 'HTTPS link' }).fill('https://team.atlassian.net/browse/DOCS-1');
  await provider.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByRole('link', { name: 'Jira' })).toHaveAttribute('href',
    'https://team.atlassian.net/browse/DOCS-1');
  await expect(editor.locator('iframe')).toHaveCount(0);
});

test('contextual heading anchors and table headers persist when saving', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  const editor = page.locator('#editContent');
  await page.evaluate(() => {
    window.tinymce.get('editContent').setContent('<h2 id="wiki-h-installation">Installation</h2><table><tbody><tr><td>Method</td><td>Path</td></tr><tr><td>GET</td><td>/site</td></tr></tbody></table>');
  });
  const handle = page.getByRole('button', { name: 'Move or edit block' });
  const options = page.getByRole('dialog', { name: 'Edit block…' });
  await editor.getByRole('heading', { name: 'Installation' }).click();
  await handle.click();
  await options.getByRole('button', { name: 'Edit anchor' }).click();
  const anchor = page.getByRole('dialog', { name: 'Edit anchor' });
  await anchor.getByRole('textbox', { name: 'Edit anchor' }).fill('setup-guide');
  await anchor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor.locator('#wiki-h-setup-guide')).toHaveAttribute('data-anchor-aliases', 'wiki-h-installation');

  await editor.getByRole('cell', { name: 'Method' }).click();
  await handle.click();
  await options.getByRole('button', { name: 'Header row' }).click();
  await expect(editor.locator('thead th').first()).toHaveText('Method');
  const saved = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes('/api/admin/pages/'));
  await page.locator('#saveDraft').click();
  const html = (await saved).postDataJSON().content.en;
  expect(html).toContain('id="wiki-h-setup-guide"');
  expect(html).toContain('data-anchor-aliases="wiki-h-installation"');
  expect(html).toContain('<thead>');
});

test('editing a tab preserves its default status, custom anchor and body', async ({ page }) => {
  await page.goto(origin + '/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  await page.evaluate(() => {
    const editor = window.tinymce.get('editContent');
    editor.setContent('<section class="wiki-tabs"><section class="wiki-tab"><h3>One</h3><div class="wiki-item-body"><p>First tab</p></div></section><section class="wiki-tab" id="wiki-b-tab-two" data-open="true"><h3 id="wiki-h-custom-two" data-heading-anchor="true" data-anchor-aliases="wiki-h-two">Two</h3><div class="wiki-item-body"><p>Second tab</p></div></section></section>');
    editor.selection.setCursorLocation(editor.getBody().querySelector('#wiki-h-custom-two'), 0);
    editor.ui.registry.getAll().menuItems.wikitabs.onAction();
  });
  const tabs = page.getByRole('dialog', { name: 'Tabs', exact: true });
  await expect(tabs.getByRole('textbox', { name: 'Title' })).toHaveValue('Two');
  await tabs.getByRole('textbox', { name: 'Title' }).fill('Updated tab');
  await tabs.getByRole('button', { name: 'Save', exact: true }).click();
  const editor = page.locator('#editContent');
  const second = editor.locator('#wiki-b-tab-two');
  await expect(second).toHaveAttribute('data-open', 'true');
  await expect(second.locator('#wiki-h-custom-two')).toHaveAttribute('data-anchor-aliases', 'wiki-h-two');
  await expect(second.getByRole('heading')).toHaveText('Updated tab');
  await expect(second.getByText('Second tab')).toBeVisible();
});

test('drawing is editable and saved without its transient canvas', async ({ page }) => {
  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();
  await expect(page.locator('#savePage')).toBeEnabled();
  await page.locator('#editContent').getByText('Documentation.', { exact: true }).click();
  await page.getByRole('button', { name: 'Insert block', exact: true }).click();
  const insert = page.getByRole('dialog', { name: 'Insert block…' });
  await insert.getByRole('searchbox').fill('drawing');
  await insert.getByRole('button', { name: 'Drawing', exact: true }).click();
  const drawing = page.getByRole('dialog', { name: 'Drawing', exact: true });
  await drawing.getByRole('textbox', { name: 'Drawing title' }).fill('Migration diagram');
  await drawing.getByRole('combobox', { name: 'Tool' }).selectOption('arrow');
  await drawing.getByRole('button', { name: 'Add shape' }).click();
  await drawing.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#editContent figure[data-drawing]')).toContainText('Migration diagram');
  const saved = page.waitForRequest(request => request.method() === 'PUT' &&
    request.url().includes('/api/admin/pages/'));
  await page.locator('#saveDraft').click();
  const html = (await saved).postDataJSON().content.en;
  expect(html).toContain('data-drawing');
  expect(html).toContain('arrow');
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
  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();
  await expect(page.locator('#savePage')).toBeEnabled();
  const editor = page.locator('#editContent');
  await editor.getByText('Documentation.', { exact: true }).click();
  await page.getByRole('button', { name: 'Insert block', exact: true }).click();
  const palette = page.getByRole('dialog', { name: 'Insert block…' });
  await palette.getByRole('searchbox').fill('/import-zip');
  await palette.getByRole('button', { name: 'ZIP', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import ZIP' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('ZIP file', { exact: true }).setInputFiles({
    name: 'pages.zip', mimeType: 'application/zip', buffer: Buffer.concat(buffers),
  });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog.getByRole('combobox')).toHaveValue('all');
  await expect(dialog).toContainText('First page');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(editor.getByText('Next page content')).toBeVisible();
  const section = editor.locator('section').filter({ has: page.getByRole('heading', { name: 'next.md' }) });
  const id = await section.getAttribute('id');
  expect(id).toMatch(/^wiki-b-import-/);
  await expect(editor.getByRole('link', { name: 'Read next' })).toHaveAttribute('href', '#' + id);
  await expect(editor.locator('img[alt="Logo"]')).toHaveAttribute('src', uploaded);
});

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`table controls insert without leaking into content at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
    await page.goto(origin + '/admin/pages');
    await page.locator('.edit-page').click();
    const save = page.locator('#savePage');
    await expect(save).toBeEnabled();
    await page.evaluate(() => {
      window.tinymce.get('editContent').setContent(
        '<p>Before</p><table><thead><tr><th>A</th><th>B</th></tr></thead>' +
        '<tbody><tr><td>One</td><td>Two</td></tr><tr><td>Three</td><td>Four</td></tr></tbody></table><p>After</p>',
      );
    });

    const content = page.locator('#editContent');
    const command = name => page.evaluate(name => {
      const editor = window.tinymce.get('editContent');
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
    await page.screenshot({ path: test.info().outputPath('table-controls.png') });

    const [response] = await Promise.all([
      page.waitForResponse(response => response.url() === origin + '/api/admin/pages/home' &&
        response.request().method() === 'PUT'),
      save.click(),
    ]);
    expect(response.ok()).toBe(true);
    const stored = response.request().postDataJSON().content.en;
    expect(stored).not.toMatch(/data-mce-|editor-table|data-table-action|scroll-active|<button/);
    expect(stored).toContain('One');
    await expect(page.getByText('Page saved.', { exact: true })).toBeVisible();
});
}

test('saving a draft does not require a browser animation frame', async ({ page }) => {
  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();
  const draft = page.locator('#saveDraft');
  await expect(draft).toBeEnabled();
  await draft.evaluate(button => {
    const requestFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    try {
      button.click();
    } finally {
      window.requestAnimationFrame = requestFrame;
    }
  });

  await expect(page.getByText('Page saved.', { exact: true })).toBeVisible();
});

for (const theme of ['dark', 'light']) {
  test(`code blocks are legible in the ${theme} page editor`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
    await page.goto(origin + '/admin/pages');
    await page.locator('.edit-page').click();
    await expect(page.locator('#savePage')).toBeEnabled();
    await page.evaluate(() => {
      window.tinymce.get('editContent').setContent(
        '<pre><code>mc.example.org</code></pre><pre class="language-javascript">const port = 25565;</pre>',
      );
    });
    const blocks = page.locator('#editContent pre');
    await expect(blocks).toHaveText(['mc.example.org', 'const port = 25565;']);
    const contrast = await blocks.evaluateAll(blocks => blocks.flatMap(block => {
      const textNodes = [block.querySelector('code') || block, ...block.querySelectorAll('.token')];
      const luminance = value => {
        const [r, g, b] = value.match(/[0-9.]+/g).map(channel => {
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
const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();if(tool==='image'||tool==='special-chars'){const name=tool==='image'?'Insert images…':'Special character';await clickEditorTool(page,name);const dialog=page.locator('.tox-dialog');await expect(dialog).toBeVisible();if(tool==='image')await expect(dialog.getByRole('tab',{name:'Upload',exact:true})).toBeVisible();await dialog.locator('.tox-dialog__footer').getByRole('button',{name:tool==='special-chars'?'Close':'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);await clickEditorTool(page,name);await expect(dialog).toBeVisible();await dialog.locator('.tox-dialog__footer').getByRole('button',{name:tool==='special-chars'?'Close':'Cancel',exact:true}).click();}else{const property=tool==='text-color'?'forecolor':'hilitecolor';await page.evaluate(property=>{const editor=window.tinymce.get('editContent');editor.selection.select(editor.getBody().querySelector('p'),true);editor.execCommand(property==='forecolor'?'ForeColor':'HiliteColor',false,'#bb4455');},property);expect(await page.locator('#editContent').innerHTML()).toContain('#bb4455');}expect(errors).toEqual([]);
});
}

test('editor markup keeps external-link fields inert and rejects unsafe link protocols', async ({ page }) => {
  const unsafe='<img src=x onerror=window.__editorXss=true>',encoded=encodeURIComponent(unsafe);
  const markup='[external-link-v2 title="'+encoded+'" description="" url="'+encodeURIComponent('javascript:alert(1)')+'" target="blank"][/external-link-v2]';
  await page.route('**/api/admin/pages/*',route=>route.fulfill({json:{page:{...pageData,content:{en:markup}}}}));
  await page.goto(origin+'/admin/pages/edit/1?space=main');
  await expect(page.locator('#savePage')).toBeEnabled();
  const result=await page.locator('#editContent').evaluate(holder=>({links:[...holder.querySelectorAll('a')].map(link=>link.getAttribute('href')),images:holder.querySelectorAll('img').length,ran:window.__editorXss}));
  expect(result.images).toBe(0);expect(result.links.every(href=>!href||!href.startsWith('javascript:'))).toBe(true);expect(result.ran).toBeUndefined();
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
      await expect(passwordTab.locator('i.fa-solid.fa-key')).toHaveCount(1);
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
      await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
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
      for (const name of [/^New sign-ins/, /^New follower/, /^New post on your feed/, /^New reply on your feed/]) {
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

test('saved site images are previewed and Delete clears the logo or restores the default favicon', async ({ page }) => {
  const logoUrl = '/media/1111111111111111.png';
  const uploadedLogoUrl = '/media/2222222222222222.webp';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=', 'base64');
  let config = {
    site: { name: 'Teralth Wiki', appearance: { logoLight: logoUrl, logoDark: logoUrl } },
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
  await page.locator('#adminNavigation [data-tab="personalization"]').click();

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
  await expect.poll(() => submitted?.appearance?.logoLight).toBe(uploadedLogoUrl);
  await page.reload();
  await page.locator('#adminNavigation [data-tab="personalization"]').click();
  await expect(logoControl.locator('img')).toHaveAttribute('src', uploadedLogoUrl);
  await expect(logoControl.locator('img')).toBeVisible();
  expect(await logoControl.locator('img').evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(logoControl.getByRole('button', { name: 'Delete photo' })).toBeEnabled();

  await logoControl.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.locator('#appearance-image-logo-light')).toHaveValue('');
  await expect(logoControl.locator('img')).toBeHidden();
  await faviconControl.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.locator('#appearance-image-favicon')).toHaveValue('/assets/favicon.svg');
  await expect(faviconControl.locator('img')).toHaveAttribute('src', '/assets/favicon.svg');

  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.appearance?.logoLight).toBe('');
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
  await page.route('**/api/admin/connections/custom-example', route => {
    submitted = route.request().postDataJSON();
    const { name, clientId, redirectUri, authorize, token, user, scope, subjectField, displayField, tokenAuth } = submitted;
    providers.push({ provider: 'custom-example', name, redirectUri });
    connections = [{ provider: 'custom-example', clientId, redirectUri,
      customConfig: { name, authorize, token, user, scope, subjectField, displayField, tokenAuth } }];
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(origin + '/admin/connections');
  const add = page.getByRole('button', { name: 'Add connection', exact: true });
  await expect(page.getByRole('button', { name: 'Add OAuth2 provider' })).toHaveCount(0);
  await add.click();
  const dropdown = page.locator('#connectionProvider');
  await expect(dropdown.locator('option')).toHaveText(['Google', 'Discord', 'GitHub', 'Custom (OAuth2)']);
  await expect(page.locator('#customSlug')).toBeHidden();
  await dropdown.selectOption('discord');
  await expect(page.locator('#connectionRedirect')).toHaveValue(providers[1].redirectUri);
  await dropdown.selectOption('custom');
  await page.locator('#customSlug').fill('example');
  await page.locator('#customName').fill('Example Identity');
  await page.locator('#connectionClient').fill('test-client');
  await page.locator('#connectionSecret').fill('test-credential');
  await page.locator('#customAuthorize').fill('https://identity.example.test/authorize');
  await page.locator('#customToken').fill('https://identity.example.test/token');
  await page.locator('#customUser').fill('https://identity.example.test/user');
  const redirectUri = 'https://wiki.test/auth/oauth/custom-example/callback';
  await expect(page.locator('#connectionRedirect')).toHaveValue(redirectUri);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect.poll(() => submitted).toMatchObject({ name: 'Example Identity', clientId: 'test-client', redirectUri, create: true });
  await expect(dropdown).toHaveCount(0);
  await page.locator('[data-edit-connection="custom-example"]').click();
  await expect(dropdown).toHaveValue('custom');
  await expect(page.locator('#customSlug')).toHaveValue('example');
  await expect(page.locator('#customSlug')).not.toBeEditable();
  await expect(page.locator('#connectionSecret')).toHaveValue('');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  connections = providers;
  await page.reload();
  await add.click();
  await expect(dropdown.locator('option')).toHaveText(['Custom (OAuth2)']);
  await expect(page.locator('#customSlug')).toBeVisible();

  customAllowed = false;
  connections = [];
  await page.reload();
  await add.click();
  await expect(dropdown.locator('option')).toHaveText(['Google', 'Discord', 'GitHub']);
});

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
  await page.goto(`${origin}/login`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  for (const name of ['GitHub', 'Google', 'Discord']) await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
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
  await page.locator('#announcementEnabled').check();
  await page.locator('#announcementMessage').fill('Release available');
  await page.locator('#announcementStyle').selectOption('success');
  await page.locator('#layoutReactions').uncheck();
  await page.locator('#layoutPagination').uncheck();
  await page.getByRole('button', { name: 'Add link', exact: true }).click();
  const link = page.locator('[data-layout-list="links"]');
  await link.getByLabel('URL').fill('https://example.test/docs');
  await link.getByLabel('English').fill('Read the docs');
  await link.locator('[data-footer-locale="es"]').fill('Leer la documentación');
  const social = page.locator('[data-layout-list="social"] .admin-layout-row');
  for (const [network, url] of [['X', 'https://x.com/example'], ['RSS', 'https://example.test/feed.xml']]) {
    await page.getByRole('button', { name: 'Add social network' }).click();
    await social.last().getByLabel('Network').selectOption(network);
    await social.last().getByLabel('URL').fill(url);
  }
  await page.locator('#saveSettings').click();
  await expect(page.getByText('Settings saved', { exact: true })).toBeVisible();
  await page.goto(origin + '/home');
  const announcement = page.locator('.tx-announcement');
  await expect(announcement).toContainText('Release available');
  const footer = page.locator('footer');
  const docs = footer.getByRole('link', { name: 'Read the docs' });
  await expect(docs).toHaveAttribute('href', 'https://example.test/docs');
  for (const [network, iconClass, url] of [['X', 'fa-x-twitter', 'https://x.com/example'], ['RSS', 'fa-rss', 'https://example.test/feed.xml']]) {
    const socialLink = page.locator('footer').getByRole('link', { name: network, exact: true });
    await expect(socialLink).toHaveText('');
    await expect(socialLink).toHaveAttribute('href', url);
    await expect(socialLink.locator('svg')).toHaveCount(0);
    const icon = socialLink.locator('i.' + iconClass);
    await expect.poll(() => icon.evaluate(node => getComputedStyle(node, '::before').content)).not.toBe('none');
    await expect(icon).toBeVisible();
  }
  await expect(page.getByText('Was this page helpful?')).toHaveCount(0);
  await announcement.getByRole('button', { name: 'Dismiss announcement' }).click();
  await page.reload();
  await expect(docs).toBeVisible();
  await expect(announcement).toHaveCount(0);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    const copyright = await footer.getByText(/©/).boundingBox();
    const usefulLink = await docs.boundingBox();
    expect(usefulLink.x).toBeGreaterThanOrEqual(copyright.x + copyright.width);
    expect(Math.abs(usefulLink.y - copyright.y)).toBeLessThan(8);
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
    const differences = ['warning', 'success', 'error'].map(style => {
      probe.dataset.style = style;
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
  await page.route('**/api/admin/statistics?days=*', route => {
    const days = Number(new URL(route.request().url()).searchParams.get('days'));
    return route.fulfill({ json: {
      totals: { visitors: days, users: 10, pages: 5, published: 4, reactions: 3, views: 80, searches: 9, growth: 20, newUsers: 2, activeUsers: 5 },
      history: [{ day: '2026-12-11', visitors: days, views: 80, users: 10, publications: 1 }],
      moods: { happy: 2, sad: 1 }, pages: [{ id: 1, title: 'Guide', total: 20 }], best: [], worst: [],
      searches: [{ term: 'guide', total: 9, empty: 2 }],
      workspaces: [{ name: 'Main', pages: 3, published: 2, views: 70 }, { name: 'Alpha', pages: 2, published: 2, views: 10 }],
    } });
  });
  await page.goto(origin + '/admin/statistics');
  await expect(page.locator('#adminNavigation [data-group="analytics"] [data-tab="statistics"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.tx-stat-summary dd').first()).toHaveText('30');
  await page.getByRole('combobox', { name: 'Period' }).selectOption('7');
  await expect(page.locator('.tx-stat-summary dd').first()).toHaveText('7');
  await expect(page.locator('[data-workspaces] tr').first()).toContainText('Alpha');
  await page.getByRole('button', { name: 'Views' }).click();
  await expect(page.locator('[data-workspaces] tr').first()).toContainText('Main');
  await expect(page.getByRole('heading', { name: 'Searches Without Results' })).toBeVisible();
  const search = page.getByRole('region', { name: 'Search Analytics' });
  const total = search.getByRole('heading', { name: 'Total Searches' }).locator('..');
  const popular = search.getByRole('heading', { name: 'Popular Searches' }).locator('..');
  const empty = search.getByRole('heading', { name: 'Searches Without Results' }).locator('..');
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
  let revision = 0;
  await page.route('**/api/admin/dashboard*', route => {
    revision++;
    if (revision !== 2) return route.fulfill({ status: 500, json: { error: 'Dashboard unavailable' } });
    return route.fulfill({ json: { visibility: 'unknown', totals: { visitors: null, users: 3, pages: 2 } } });
  });
  await page.goto(origin + '/admin');
  await expect(page.locator('#adminContent [role="alert"]')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'General Statistics' })).toBeVisible();
  await expect(page.locator('.tx-overview-bars strong').first()).toHaveText('—');
  const refresh = page.getByRole('button', { name: 'Refresh status' });
  await refresh.click();
  await expect(page.locator('.Toastify__toast')).toBeVisible();
  await expect(refresh).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'General Statistics' })).toBeVisible();
});

test('admin home opens Overview with grouped navigation and site overview', async ({ page }) => {
  await page.goto(`${origin}/admin`);
  await expect(page.locator('link[href*="/authentication"]')).toHaveCount(0);
  await expect(page.locator('#adminPanel h1')).toHaveText('Overview');
  await expect(page.locator('#footerCopyright')).toHaveText(/^© \d{4} Teralth Wiki$/);
  await expect(page.locator('.admin-brand')).toContainText('Teralth Wiki');
  await expect(page.locator('.admin-brand')).toBeVisible();
  expect((await page.locator('.admin-brand').boundingBox()).y).toBeLessThan(45);
  await expect(page.locator('#adminNavigation .admin-nav-group')).toHaveCount(6);
  await expect(page.locator('#adminNavigation [data-tab="dashboard"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('#sidebar').getByRole('link', { name: 'View Wiki' })).toHaveAttribute('href', '/');
  await expect(page.locator('.tx-overview-bars > div')).toHaveCount(6);
  await expect(page.getByRole('heading', { name: 'General Statistics' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'System Health' })).toBeVisible();
  await expect(page.locator('#dashboardUpdateStatus')).toContainText('unavailable for this role');
});

for (const [theme, fill, background] of [
  ['light', 'rgb(232, 232, 232)', 'rgb(255, 255, 255)'],
  ['dark', 'rgb(35, 35, 35)', 'rgb(9, 9, 9)'],
]) {
  test(`initial loading skeleton uses the ${theme} theme palette`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
    let unblock;
    const pending = new Promise(resolve => { unblock = resolve; });
    await page.route('**/api/config', async route => {
      await pending;
      await route.continue();
    });
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      const skeleton = page.getByRole('status').first();
      await expect(skeleton).toBeVisible();
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^$/);
      await expect(page.getByRole('article')).toHaveCount(0);
    } finally {
      unblock();
    }
    await expect(page.getByRole('article')).toBeVisible();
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
await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await clickEditorTool(page,"Expandable");let dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Reveal details');await dialog.getByRole('button',{name:'Save',exact:true}).click();await page.evaluate(()=>{const editor=window.tinymce.get('editContent'),spoiler=editor.getBody().querySelector('.wiki-spoiler');editor.selection.select(spoiler.querySelector('summary'),true);editor.ui.registry.getAll().buttons.wikieditspoiler.onAction();});await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Renamed <spoiler>');await dialog.getByRole('button',{name:'Save',exact:true}).click();await page.evaluate(()=>{const editor=window.tinymce.get('editContent');editor.getBody().querySelector('.spoiler-body').innerHTML='<div class="hint success" data-callout="success"><div class="hint-body"><p>Nested callout</p></div></div><div class="wiki-code-group"><div class="wiki-code-file" data-language="text" data-filename="example.txt"><pre><code>Example</code></pre></div></div>';editor.dispatch('change');});await clickEditorTool(page,"Source code");await expect(page.locator('.cm-editor')).toBeVisible();await page.locator('dialog.tx-dialog').getByRole('button',{name:'Cancel',exact:true}).click();await expect(page.locator('#editContent .wiki-spoiler .hint.success')).toHaveCount(1);await expect(page.locator('#editContent .wiki-spoiler .wiki-code-file')).toHaveCount(1);const saved=page.waitForRequest(request=>request.method()==='PUT'&&request.url().includes('/api/admin/pages/'));await page.locator('#savePage').click();const content=(await saved).postDataJSON().content.en;expect(content).toContain('Renamed &lt;spoiler&gt;');expect(content).toContain('wiki-spoiler');expect(content).toContain('hint success');expect(content).toContain('wiki-code-file');expect(content).not.toMatch(/data-mce-|data-wiki-ui|editor-spoiler-delete| open=/);
});

  test('spoiler deletion removes only the chosen block', async ({ page }) => {
await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await clickEditorTool(page,"Expandable");const dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Details');await dialog.getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('#editContent .wiki-spoiler')).toHaveCount(1);await page.locator('#editContent .wiki-spoiler summary').hover();await page.getByRole('button',{name:'Move or edit block',exact:true}).click();await page.getByRole('dialog',{name:'Edit block…'}).getByRole('button',{name:'Delete',exact:true}).click();await expect(page.locator('#editContent .wiki-spoiler')).toHaveCount(0);await expect(page.locator('#editContent')).toContainText('Documentation.');
});

  test('native spoiler and code-file inputs stay inside their respective dialog panels', async ({ page }) => {
await page.goto(origin+'/admin/pages');await page.locator('#pageRows .edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();await clickEditorTool(page,"Expandable");const dialog=page.locator('.tox-dialog'),input=dialog.getByRole('textbox',{name:'Title',exact:true});await input.fill('Title typed on first opening');await expect(input).toHaveValue('Title typed on first opening');const box=await input.boundingBox();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await clickEditorTool(page,"Code block");const field=dialog.getByRole('textbox',{name:'File name',exact:true});await expect(field).toBeVisible();const other=await field.boundingBox(),panel=await field.locator('..').boundingBox();expect(box.width).toBeGreaterThan(200);expect(other.width).toBeGreaterThan(200);expect(other.x).toBeGreaterThanOrEqual(panel.x);expect(other.x+other.width).toBeLessThanOrEqual(panel.x+panel.width+1);await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});

for (const width of [1440, 390]) {
  test(`administration navigation and separate page editor at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages`);
    await expect(page.locator('#pageRows .edit-page')).toBeVisible();
    if (width < 680) await page.locator('#openSidebar').click();
    await expect(page.locator('#adminNavigation [data-tab]')).toHaveCount(25);
    await expect(page.locator('#adminNavigation [data-tab="jobs"]')).toBeVisible();
    await expect(page.locator('#spacePicker')).toBeHidden();
    await expect(page.locator('#searchInput')).toBeHidden();
    await expect(page.locator('.tx-support-card:visible')).toBeHidden();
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
    await expect(page.locator('#editContent')).toContainText('Getting started');
    await expect(page.locator('.wiki-editor-preview')).toHaveCount(0);
    await page.locator('#editTitle').fill('Updated');
    await expect(page.locator('#editorHeading')).toHaveText('Edit page: Updated');
    const savedRequest = page.waitForRequest(request => request.method() === 'PUT' && request.url().includes('/api/admin/pages/'));
    await page.locator('#savePage').click({ timeout: 5000 });
    expect((await savedRequest).postDataJSON().titles.en).toBe('Updated');
    await expect(page.locator('#pageEditor')).toBeVisible();
    await expect(page.locator('html > body')).not.toHaveClass(/editor-mode/);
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
    await expect(page.locator('#adminNavigation [data-tab]')).toHaveCount(3);
    await expect(page.locator('#adminNavigation [data-tab="dashboard"]')).toBeVisible();
    await expect(page.locator('#adminNavigation [data-tab="pages"]')).toBeVisible();
    await expect(page.locator('#adminNavigation [data-tab="jobs"]')).toHaveCount(0);
    await expect(page.locator('#adminNavigation [data-tab="users"]')).toHaveCount(0);
});

test('general settings and languages retain their existing controls', async ({ page }) => {
  await page.route('**/api/admin/site-access', route => route.fulfill({ json: { mode: 'public' } }));
  await page.goto(`${origin}/admin/pages`);
  await page.locator('#adminNavigation [data-tab="settings"]').click();
  await expect(page.locator('#siteTimeZone')).toBeVisible();
  await expect(page.locator('[data-visibility]')).toBeEnabled();
  await expect(page.locator('#saveSettings')).toBeVisible();
  await expect(page.locator('.admin-section').filter({ has: page.locator('#siteTimeZone') }).locator('#saveSettings')).toBeVisible();
  await page.locator('#adminNavigation [data-tab="languages"]').click();
  await expect(page.locator('#addLanguage')).toBeVisible();
  await expect(page.locator('#saveLanguages')).toBeVisible();
});

test('administration navigation and profile controls stay in the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`${origin}/admin`);
  await expect(page.locator('.topbar')).toBeHidden();
  const appearance = page.locator('#sidebar').getByRole('region', { name: 'Appearance' });
  await expect(appearance.getByRole('heading', { name: 'Appearance' })).toBeVisible();
  await expect(appearance.locator('[data-tab="personalization"]')).toBeVisible();
  await page.locator('#adminSidebarProfile summary').click();
  for (const name of ['Settings', 'Administration', 'View Profile']) {
    await expect(page.locator('#adminSidebarProfile').getByRole('link', { name })).toBeVisible();
  }
  await expect(page.locator('#adminSidebarProfile').getByRole('button', { name: 'Logout' })).toBeVisible();
  const account = page.locator('#adminSidebarProfile summary');
  const actions = page.locator('.admin-profile-actions');
  const bounds = await actions.boundingBox();
  const trigger = await account.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThan(trigger.y);
  await page.screenshot({ path: test.info().outputPath('overview-profile.png') });
  await actions.getByRole('link', { name: 'View Profile' }).focus();
  await page.keyboard.press('Escape');
  await expect(actions).toBeHidden();
  await expect(account).toBeFocused();
  const sidebar = page.locator('#adminNavigation');
  const content = sidebar.getByRole('region', { name: 'Content' });
  await expect(content.locator('[data-tab]')).toHaveText(['Site Spaces', 'Pages', 'Categories']);
  await expect(sidebar.getByRole('region', { name: 'Analytics' }).locator('[data-tab="statistics"]')).toBeVisible();
});

test('Layout cards and profile menu fit at 320px in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.addInitScript(() => localStorage.setItem('wiki-theme', 'dark'));
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki' }, spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en', 'es'], languageCatalog: [], captcha: { enabled: false },
  } }));
  await page.goto(`${origin}/admin/layout`);
  const content = page.locator('#adminContent');
  const navigation = content.getByRole('heading', { name: 'Navigation' });
  await expect(navigation).toBeVisible();
  const cards = content.locator(':scope > .admin-section');
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(12);
  expect(first.x + first.width).toBeLessThanOrEqual(320);
  await page.screenshot({ path: test.info().outputPath('layout-mobile.png') });
  const title = await page.getByRole('heading', { name: 'Layout', exact: true }).boundingBox();
  const theme = await page.locator('#themeToggle').boundingBox();
  expect(theme.x).toBeGreaterThan(title.x);
  expect(theme.y).toBeLessThan(title.y + title.height);
  await page.locator('#themeToggle').click();
  await expect(page.locator('body')).toHaveClass(/light/);
  await page.locator('#openSidebar').click();
  const profile = page.locator('#adminSidebarProfile');
  const brand = page.locator('#sidebar .admin-brand');
  const mark = await brand.locator('.admin-brand-initials').boundingBox();
  const siteTitle = await brand.locator('strong').boundingBox();
  expect(siteTitle.x).toBeGreaterThan(mark.x + mark.width);
  expect(siteTitle.y).toBeLessThan(mark.y + mark.height);
  const language = profile.locator('.admin-profile-actions #languageButton');
  await expect(language).toBeHidden();
  await profile.locator('summary').click();
  const logout = profile.getByRole('button', { name: 'Logout' });
  await expect(logout).toBeInViewport();
  await logout.click({ trial: true });
  await page.screenshot({ path: test.info().outputPath('profile-mobile-light.png') });
  await language.click();
  const spanish = profile.locator('[data-lang="es"]');
  await expect(spanish).toBeInViewport();
  await language.press('Escape');
  await expect(language).toBeFocused();
  await expect(spanish).toBeHidden();
  await language.click();
  await spanish.click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('wiki-language'))).toBe('es');
  await expect(page.getByRole('heading', { name: 'Diseño', exact: true })).toBeVisible();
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
  await expect(prompt.getByRole('button', { name: 'Submit' })).toBeVisible();
  expect(await prompt.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: test.info().outputPath('password-prompt-mobile.png') });
});

for (const permission of ['settings.identity', 'settings.support', 'settings.seo']) {
  test(`general settings exposes only ${permission} to a limited role`, async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({
      json: { user: { username: 'Editor', permissions: ['admin.view', permission] }, csrfToken: 'test' },
    }));
    await page.goto(`${origin}/admin/pages`);
    await page.goto(origin + '/admin/' + ({ 'settings.support': 'support-card', 'settings.identity': 'personalization', 'settings.seo': 'seo' })[permission]);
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
  test(`identity uploads are consistent and grouped at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages`);
    if (width < 680) await page.locator('#openSidebar').click();
    await page.locator('#adminNavigation [data-tab="personalization"]').click();
    await expect(page.locator('#siteName')).toBeVisible();
    const light = page.locator('#siteLogoFile'), dark = page.locator('#siteLogoDarkFile');
    const logo = light, favicon = page.locator('#faviconFile');
    await expect(dark).toBeAttached();
    const lightControl = light.locator('xpath=following-sibling::div[contains(@class,"tx-photo-upload")]');
    const darkControl = dark.locator('xpath=following-sibling::div[contains(@class,"tx-photo-upload")]');
    await expect(lightControl).toBeVisible();
    await expect(darkControl).toBeVisible();
    const lightBox = await lightControl.boundingBox(), darkBox = await darkControl.boundingBox();
    if (width > 700) expect(Math.abs(lightBox.y - darkBox.y)).toBeLessThan(2);
    else expect(darkBox.y).toBeGreaterThan(lightBox.y);
    const styles = async element => element.evaluate(el => {
      const style = getComputedStyle(el);
      return { height: style.minHeight, border: style.borderStyle, background: style.backgroundColor };
    });
    expect(await styles(logo)).toEqual(await styles(favicon));
    await expect(page.getByRole('heading', { name: 'Basics' })).toBeVisible();
    await expect(favicon).toBeAttached();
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
      const card = preview ? document.getElementById('supportPreviewCard') : document.querySelector('.tx-support-card');
      const button = preview ? document.getElementById('supportPreviewButton') : document.querySelector('.tx-support-card .tx-support-action');
      const title = preview ? document.getElementById('supportPreviewTitle') : document.querySelector('.tx-support-card .font-semibold');
      const style = element => { if (!element) return null; const s = getComputedStyle(element); return { background: s.backgroundColor, image: s.backgroundImage, color: s.color }; };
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
    await page.goto(origin+'/home');
    if(width<768)await page.getByRole('button',{name:'Open navigation',exact:true}).click();await expect(page.locator('.tx-support-card:visible')).toBeVisible();
    await expect(page.locator('.tx-support-card:visible').getByText('Keep pending title', { exact: true })).toBeVisible();
    expect(await colors(false)).toEqual(defaults);
    await page.goto(`${origin}/admin/support-card`);
    for (const [id, value] of Object.entries({ supportBackground:'#112233', supportBackgroundEnd:'#445566', supportButtonBackground:'#334455', supportButtonBackgroundEnd:'#556677' })) await page.locator('#'+id).fill(value);
    const custom = await colors(true);
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted?.support?.buttonBackground).toBe('#334455');
    await page.goto(origin+'/home');
    if(width<768)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    await expect(page.locator('.tx-support-card:visible')).toBeVisible();
    await expect(page.locator('.tx-support-card:visible')).toHaveCSS('background-image', /linear-gradient/);
    expect(await colors(false)).toEqual(custom);
    await page.goto(`${origin}/admin/support-card`);
    for (const id of ['supportBackground','supportBackgroundEnd','supportButtonBackground','supportButtonBackgroundEnd']) await page.locator('#'+id).fill('');
    await expect(page.locator('#supportButtonBackground + input[type="color"]')).toHaveValue('#813cf0');
    expect(await colors(true)).toEqual(defaults);
    await page.locator('#saveSettings').click();
    await expect.poll(() => submitted?.support?.buttonBackground).toBe('');
    await page.goto(origin+'/home');
    if(width<768)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    await expect(page.locator('.tx-support-card:visible')).toBeVisible();
    await expect(page.locator('.tx-support-card:visible').getByText('Keep pending title', { exact: true })).toBeVisible();
    expect(await colors(false)).toEqual(defaults);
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
  await page.goto(`${origin}/admin/personalization`);
  await expect(page.locator('#faviconFile')).toBeAttached();
  await page.locator('#siteName').fill('Example');
  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.name).toBe('Example');
  await expect(page.getByText('Settings saved', { exact: true })).toBeVisible();
  await page.goto(`${origin}/admin/layout`);
  await page.locator('#sidebarLabelInput').fill('Footer label');
  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.sidebarLabel).toBe('Footer label');
  await expect(page.getByText('Settings saved', { exact: true })).toBeVisible();
  await page.goto(`${origin}/admin/seo`);
  await page.locator('#seoDescription').fill('Site description');
  await page.locator('#seoCanonical').fill('https://example.test/docs');
  await page.locator('#seoIndexable').uncheck();
  await page.locator('#saveSettings').click();
  await expect.poll(() => submitted?.seo).toMatchObject({ description: 'Site description', canonicalBase: 'https://example.test/docs', indexable: false });
  await page.goto(`${origin}/admin/support-card`);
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
  await page.goto(origin + '/home');
  await expect(page.locator('.tx-support-card:visible')).toContainText('Help');
  await expect(page.locator('.tx-support-card:visible')).toHaveCSS('background-image', /linear-gradient/);
});

for (const width of [1440, 390]) {
  test(`support preview adapts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/admin/pages`);
    if (width < 680) await page.locator('#openSidebar').click();
    await page.goto(`${origin}/admin/support-card`);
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
await page.goto(origin+'/admin/pages');await expect(page.locator('#sidebar')).toHaveCSS('background-color','rgb(17, 17, 17)');await page.locator('#themeToggle').click();await expect(page.locator('body')).toHaveClass(/light/);await expect(page.locator('#sidebar')).toHaveCSS('background-color','rgb(250, 250, 250)');await page.locator('#adminSidebarProfile summary').click();await expect(page.locator('.admin-profile-actions')).toBeVisible();await page.locator('#adminSidebarProfile summary').click();await page.locator('#newPage').click();await expect(page.locator('#pageEditor')).toBeVisible();await expect(page.locator('#savePage')).toBeEnabled();await page.locator('#cancelEditor').click();await expect(page.locator('#pageRows')).toBeVisible();
});

test('editor back confirms unsaved changes and creation keeps its fields',async({page})=>{
await page.goto(origin+'/admin/pages');await page.locator('#newPage').click();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#editorHeading')).toHaveText('Create new page');await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();for(const selector of ['#editIconMode','#editLanguage','#editPageType'])await expect(page.locator(selector)).toBeVisible();await page.locator('#editTitle').fill('Draft');await page.locator('#cancelEditor').click();await page.locator('dialog.tx-dialog .dialog-cancel').click();await expect(page.locator('#pageEditor')).toBeVisible();await page.locator('#cancelEditor').click();await page.locator('dialog.tx-dialog .dialog-confirm').click();await expect(page.locator('#pageRows')).toBeVisible();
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
  await page.getByRole('button', { name: 'Add user' }).click();
  await expect(page).toHaveURL(/\/admin\/users\/new$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Add user' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Add user' }).click();
  const form = page.locator('#createUserForm');
  await form.getByRole('button', { name: 'Create user' }).click();
  expect(requests).toHaveLength(0);
  await form.getByLabel('Username').fill('wiki-editor');
  await form.getByLabel('Email address').fill('editor@example.test');
  await form.getByRole('button', { name: 'Generate password' }).click();
  await expect(form.getByLabel('Initial password')).toHaveValue(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)(?=.*[!@#$%&*]).{24}$/);
  const change = form.getByRole('switch', { name: 'Require password change at sign-in' });
  await expect(change).toBeChecked();
  await change.uncheck();
  await form.getByRole('combobox', { name: 'Select a role' }).selectOption('editor');
  const activation = form.getByRole('switch', { name: 'User enabled' });
  await expect(activation).not.toBeChecked();
  await expect(form.getByText('Requires email verification (SMTP).')).toBeVisible();
  await activation.check();
  await expect(form.getByText('Can sign in without email verification.')).toBeVisible();
  await form.getByRole('button', { name: 'Create user' }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByText('wiki-editor', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ username: 'wiki-editor', fullName: '', roleKey: 'editor', mustChangePassword: false, enableUser: true });
});
