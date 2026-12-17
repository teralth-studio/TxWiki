import {clickEditorTool} from './helpers/editor-tools';
import {waitForClassicEditor} from './helpers/classic-editor';
const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import { registerEditorRuntime } from './helpers/editor-runtime.js';
import pagePolicy from '../scripts/page-html-policy.js';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { createRequire } from 'node:module';

const loadModule = createRequire(path.join(process.cwd(), 'playwright.config.js'));
const { importMarkdown, MarkdownImportError } = loadModule('./scripts/markdown-import');
const sanitizeHtml = loadModule('sanitize-html');
const policyContext = {};
policyContext.policy = pagePolicy;
const clean = (html) => sanitizeHtml(html, policyContext.policy);
let server;
let origin;

test.beforeAll(async () => {
  const app = express();
  registerEditorRuntime(app);
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use(publicScripts, publicStaticOnly);
  app.get(/^\/.*$/, sendPublicHtml('index.html'));
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const markdown =
  '# Imported guide\n\n## Installation\n\n### Configuration\n\nText with **bold** and [docs](https://example.test/docs).\n\n![Logo](https://example.test/logo.png)\n\n- First\n- Second\n\n| Key | Value |\n| --- | --- |\n| a | b |\n\n```js\nconst example = "<script>";\n```\n\n<script>window.mdExecuted=true</script>';

for (const mode of ['new', 'edit']) {
  for (const [width, theme] of [
    [390, 'dark'],
    [1440, 'light'],
  ]) {
    test(`Markdown import uses TinyMCE for ${mode} pages at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.addInitScript(
        (selectedTheme) => {
          localStorage.setItem('txwiki.theme', selectedTheme);
          localStorage.setItem('txwiki.lang', 'en');
          localStorage.setItem('txwiki.admin.lang', 'en');
          document.cookie = 'teralth_cookie_consent=accepted; path=/';
        },
        theme,
      );
      const errors = [];
      const pages = [
        {
          id: 1,
          slug: 'home',
          titles: { en: 'Original page', es: 'Página original' },
          content: { en: '<h1>Original content</h1>', es: '<p>Texto conservado</p>' },
          icon: 'none',
          page_type: 'content',
        },
      ];
      let imports = 0;
      let saves = 0;
      let payload;
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('https://example.test/**', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>',
        }),
      );
      await page.route('**/api/**', async (route) => {
        const request = route.request();
        const endpoint = new URL(request.url()).pathname;
        if (endpoint === '/api/admin/editor/capabilities') return route.continue();
        let data = { ok: true };
        if (endpoint === '/api/admin/pages/preview')
          return route.fulfill({ json: { html: require('../scripts/editor-content').cleanContent(request.postDataJSON().html) } });
        if (endpoint === '/api/auth/me')
          data = {
            user: { id: 1, username: 'Admin', role: 'administrator', isPrimaryAdmin: true },
            csrfToken: 'dummy-csrf',
          };
        else if (endpoint === '/api/config')
          data = {
            site: { name: 'Wiki' },
            spaces: [{ slug: 'main', name: 'Docs' }],
            languages: ['en', 'es'],
            captcha: { enabled: false },
          };
        else if (endpoint === '/api/admin/editor/markdown/import') {
          imports++;
          expect(request.headers()['x-csrf-token']).toBe('dummy-csrf');
          try {
            data = { html: importMarkdown(request.postDataJSON().markdown, clean).html };
          } catch (error) {
            if (!(error instanceof MarkdownImportError)) throw error;
            return route.fulfill({ status: error.status, json: { error: error.message } });
          }
        } else if (endpoint === '/api/pages' || endpoint === '/api/admin/pages')
          data = {
            pages,
            categories: [],
            homePageSlug: 'home',
            page:
              pages.find((item) => item.slug === new URL(request.url()).searchParams.get('slug')) ||
              pages[0],
            reactions: [],
          };
        else if (endpoint.startsWith('/api/admin/pages/') && request.method() === 'PUT') {
          saves++;
          payload = request.postDataJSON();
          const slug = endpoint.split('/').at(-1);
          const index = pages.findIndex((item) => item.slug === slug);
          const saved = {
            id: index < 0 ? 2 : 1,
            slug,
            titles: payload.titles,
            content: payload.content,
            icon: payload.icon,
            page_type: payload.pageType,
            publication_status: payload.publicationStatus,
          };
          if (index < 0) pages.push(saved);
          else pages[index] = saved;
          data = { ok: true, slug, space: 'main' };
        } else if (
          endpoint.startsWith('/api/admin/pages/') ||
          endpoint.startsWith('/api/pages/')
        )
          data = { page: pages.find((item) => item.slug === endpoint.split('/').at(-1)), reactions: [] };
        await route.fulfill({ json: data });
      });

      await page.goto(origin + (mode === 'new' ? '/admin/pages/new?space=main' : '/admin/pages/edit/1?space=main'));
      const editor = await waitForClassicEditor(page);
      const language = page.getByRole('combobox', {name:'Language', exact:true});
      const title = page.getByRole('textbox', {name:'Title *', exact:true});
      if (mode === 'new') {
        await language.selectOption('es');
        await title.fill('Página original');
        await editor.fill('Texto conservado');
        await language.selectOption('en');
        await title.fill('Imported guide');
      }

      await clickEditorTool(page, 'Import Markdown');
      const popup = page.getByRole('region', {name:'Import Markdown'});
      await expect(popup.getByRole('heading')).toHaveText('Import Markdown');
      const file = popup.getByLabel('.md file', { exact: true });
      await expect(popup.locator('textarea')).toHaveCount(0);
      await expect(popup.locator('.wiki-markdown-preview')).toHaveCount(0);
      const confirm = popup.getByRole('button', {name:'Import', exact:true});
      await file.setInputFiles({
        name: 'guide.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from(markdown),
      });
      await expect(confirm).toBeEnabled();
      await confirm.click();
      await expect(popup).toHaveCount(0);
      expect(imports).toBe(1);
      await expect(editor.locator('h2')).toHaveText('Installation');
      await expect(editor.locator('h3')).toHaveText('Configuration');
      await expect(editor.locator('img')).toHaveAttribute(
        'src',
        'https://example.test/logo.png',
      );
      await expect(editor.locator('table')).toBeVisible();
      await expect(editor.locator('pre code')).toContainText(
        'const example = "<script>";',
      );
      await expect(editor).toContainText('Configuration');
      expect(await page.evaluate(() => !!window.mdExecuted)).toBe(false);
      await language.selectOption('es');
      await expect(editor).toContainText('Texto conservado');
      await language.selectOption('en');
      await expect(editor.locator('h2')).toHaveText('Installation');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expect(page.locator('.tox-dialog')).toHaveCount(0);
      await page.getByRole('button', {name:'Save draft', exact:true}).click();
      await expect.poll(() => saves).toBe(1);
      await expect(page.getByText('Draft saved', {exact:true})).toBeVisible();
      expect(payload.publicationStatus).toBe('draft');
      expect(payload.content.es).toContain('Texto conservado');
      expect(payload.content.en).toContain('Installation');
      await page.goto(origin + '/admin/pages/edit/' + (mode === 'new' ? 2 : 1) + '?space=main');
      await expect(editor.locator('h2')).toHaveText('Installation');
      expect(errors).toEqual([]);
    });
  }
}
