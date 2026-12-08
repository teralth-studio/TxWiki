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
          localStorage.setItem('wiki-theme', selectedTheme);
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

      await page.goto(origin + '/admin/pages');
      if (mode === 'new') await page.locator('#newPage').click();
      else await page.locator('.edit-page').click();
      await expect(page.locator('#savePage')).toBeEnabled();
      await expect(page.locator('#importMarkdown')).toHaveCount(0);
      if (mode === 'new') {
        await page.locator('#editLanguage').selectOption('es');
        await page.locator('#editTitle').fill('Página original');
        await page.locator('#editContent').fill('Texto conservado');
        await page.locator('#editLanguage').selectOption('en');
        await page.locator('#editTitle').fill('Imported guide');
      }

      const fileMenu = page.locator('.wiki-tinymce-toolbar .tox-mbtn').filter({ hasText: 'File' });
      await fileMenu.click();
      await page.getByRole('menuitem', { name: 'Import Markdown', exact: true }).click();
      const popup = page.locator('.tx-dialog');
      await expect(popup.getByRole('heading')).toHaveText('Import Markdown');
      const file = popup.getByLabel('Markdown file', { exact: true });
      await expect(popup.locator('textarea')).toHaveCount(0);
      await expect(popup.locator('.wiki-markdown-preview')).toHaveCount(0);
      const confirm = popup.locator('.dialog-confirm');
      await expect(confirm).toBeDisabled();
      await file.setInputFiles({
        name: 'guide.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from(markdown),
      });
      await expect(confirm).toBeEnabled();
      if (mode === 'edit') await popup.locator('input[role="switch"]').check();
      await confirm.click();
      if (mode === 'edit') {
        await expect(popup.locator('.dialog-validation')).toContainText('replaced');
        await expect(popup.locator('.wiki-markdown-preview')).toHaveCount(0);
        await confirm.click();
      }
      await expect(popup).toHaveCount(0);
      expect(imports).toBe(1);
      await expect(page.locator('#editContent h2')).toHaveText('Installation');
      await expect(page.locator('#editContent h3')).toHaveText('Configuration');
      await expect(page.locator('#editContent img')).toHaveAttribute(
        'src',
        'https://example.test/logo.png',
      );
      await expect(page.locator('#editContent table')).toBeVisible();
      await expect(page.locator('#editContent pre code')).toContainText(
        'const example = "<script>";',
      );
      await expect(page.locator('.wiki-editor-preview')).toContainText('Configuration');
      expect(await page.evaluate(() => !!window.mdExecuted)).toBe(false);
      await page.locator('#editLanguage').selectOption('es');
      await expect(page.locator('#editContent')).toContainText('Texto conservado');
      await page.locator('#editLanguage').selectOption('en');
      await expect(page.locator('#editContent h2')).toHaveText('Installation');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await expect(page.locator('.tox-dialog')).toHaveCount(0);
      await page.locator('#saveDraft').click();
      await expect.poll(() => saves).toBe(1);
      await expect(page.locator('.Toastify__toast')).toContainText('Page saved');
      expect(payload.publicationStatus).toBe('draft');
      expect(payload.content.es).toContain('Texto conservado');
      expect(payload.content.en).toContain('Installation');
      await expect(page.locator('#pageEditor')).toBeVisible();
      await page.reload();
      await expect(page.locator('#savePage')).toBeEnabled();
      await expect(page.locator('#importMarkdown')).toHaveCount(0);
      await expect(page.locator('#editContent h2')).toHaveText('Installation');
      expect(errors).toEqual([]);
    });
  }
}
