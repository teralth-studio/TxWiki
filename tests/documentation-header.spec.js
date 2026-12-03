import { registerEditorRuntime } from './helpers/editor-runtime.js';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'path';
import { publicScripts, publicStaticOnly, sendPublicHtml } from '../scripts/public-scripts.js';
import { sanitizePagePreview } from './helpers/page-policy.js';

let server;
let origin;
const documentPage = {
  id: 1,
  slug: 'home',
  titles: { en: 'Home' },
  content: { en: '<h1>Home</h1><h2>Getting started</h2><p>Documentation.</p>' },
};

test.beforeAll(async () => {
  const app = express(); registerEditorRuntime(app);
  app.use((_req,res,next)=>{res.set('Content-Security-Policy',"script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'");next();});
  app.use(express.json({ limit: '3mb' }));
  app.post('/api/admin/pages/preview', (req, res) => res.json({ html: sanitizePagePreview(req.body.html) }));
  app.get('/api/config', (req, res) => res.json({
    site: { name: 'Teralth Wiki' },
    spaces: [{ slug: 'main', name: 'Documentation' }],
    languages: ['en'],
    captcha: { enabled: false },
  }));
  app.get('/api/auth/me', (req, res) => res.json({
    user: { username: 'Administrator', role: 'administrator' },
    csrfToken: 'test',
  }));
  app.get('/api/pages', (req, res) => res.json({
    pages: [documentPage], categories: [], homePageSlug: 'home',
    page: documentPage, reactions: [], myReaction: '',
  }));
  app.get('/api/admin/dashboard', (req, res) => res.json({
    version: '1.6.5', timeZone: 'UTC', updatePermission: false,
    totals: { users: 1, visitors: 0, pages: 1, reactions: 0, happy: 0, neutral: 0, sad: 0 }, series: [],
  }));
  app.get('/api/admin/categories', (req, res) => res.json({ categories: [] }));
  app.get('/api/admin/pages', (req,res) => res.json({ pages: [documentPage], categories: [], homePageSlug: 'home' }));
  app.get('/api/admin/pages/:slug', (req,res) => res.json({ page: documentPage }));
  app.use('/languages', express.static(path.join(process.cwd(), 'languages')));
  app.use('/vendor/prism', express.static(path.join(process.cwd(), 'node_modules', 'prismjs')));
  app.use('/vendor/fontawesome', express.static(path.join(process.cwd(), 'node_modules', '@fortawesome', 'fontawesome-free')));
  app.get('/production-errors', sendPublicHtml('index.html'));
  // Exercise the same bundled JS/CSS as production, including terminal errors.
  app.use(publicScripts, publicStaticOnly);
  app.get('/', sendPublicHtml('index.html'));
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.get(/^\/admin(?:\/.*)?$/, sendPublicHtml('index.html'));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test('heading fold controls are removed everywhere and the H1 title is not highlighted in the sections rail', async ({ page }) => {
  const legacyPage = {
    ...documentPage,
    content: {
      en: '<h1>Home<button type="button" data-wiki-fold-control aria-expanded="false">▸</button></h1><h2 hidden data-wiki-folded="true">Getting started</h2><p>Documentation.</p>',
    },
  };
  await page.route('**/api/pages', route => route.fulfill({
    json: { pages: [legacyPage], categories: [], homePageSlug: 'home', page: legacyPage, reactions: [], myReaction: '' },
  }));
  await page.goto(origin);
  await expect(page.locator('#article [data-wiki-fold-control]')).toHaveCount(0);
  await expect(page.locator('#article h2')).toBeVisible();
  await expect(page.locator('#tocLinks a[data-toc-index="0"]')).not.toHaveClass(/active/);

  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();
  await expect(page.locator('#savePage')).toBeEnabled();
  await page.evaluate(() => {
    const editor = window.tinymce.get('editContent');
    editor.setContent('<h1>Home</h1><h2>Getting started</h2><p>Documentation.</p>');
    editor.dispatch('change');
  });
  await expect.poll(() => page.evaluate(() =>
    window.tinymce.get('editContent').getBody().querySelectorAll('[data-wiki-fold-control]').length,
  )).toBe(0);
  await expect(page.locator('#pageEditorOutlineLinks a[data-toc-index="0"]')).not.toHaveClass(/active/);
});

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`editor preview uses public typography and active theme at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => { localStorage.setItem('wiki-theme', theme); document.cookie = 'teralth_cookie_consent=accepted; path=/'; }, theme);
    await page.route('**/api/config', route => route.fulfill({ json: { site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Docs' }], languages: ['en'], captcha: { enabled: false }, theme: { stylesheet: '/theme-assets/custom/theme.css', version: 'test', values: { accent: '#a100f2' }, settingTypes: { accent: 'color' } } } }));
    await page.route('**/theme-assets/custom/theme.css*', route => route.fulfill({ contentType: 'text/css', body: 'body.wiki-mode #article h2 { color: var(--theme-setting-accent) !important; }' }));
    await page.route('https://example.test/logo.png', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>' }));
    await page.goto(origin);
    await expect(page.locator('#article h2')).toHaveCSS('color', 'rgb(161, 0, 242)');
    await page.locator('body').evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => {}))));
    const expected = await page.locator('#article').evaluate(element => {
      const css = getComputedStyle(element), heading = getComputedStyle(element.querySelector('h2'));
      return { family: css.fontFamily, color: css.color, lineHeight: css.lineHeight, headingColor: heading.color, weight: heading.fontWeight, background: getComputedStyle(document.body).backgroundColor };
    });
    await page.goto(origin + '/admin/pages'); await page.locator('.edit-page').click();
    await page.locator('#editContent').evaluate(element => {
      element.innerHTML = '<h2>Styled section</h2><p>Public typography and <strong>bold text</strong>.</p><table><tr><th>Platform</th><th>Link</th></tr><tr><td>Website</td><td>Docs</td></tr></table><p><img src="https://example.test/logo.png" alt="Logo"></p>';
      element.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#pageLevelTabs').getByRole('tab',{name:'View',exact:true}).click();
    await expect(page.locator('.wiki-editor-preview')).toBeVisible();
    const frame = page.locator('.editor-preview-frame');
    await expect(frame.locator('body')).toHaveClass(/wiki-preview/);
    await expect(frame.locator('#article')).toHaveCSS('font-family', expected.family);
    await expect(frame.locator('#article')).toHaveCSS('color', expected.color);
    await expect(frame.locator('#article')).toHaveCSS('line-height', expected.lineHeight);
    await expect(frame.locator('#article h2')).toHaveCSS('color', expected.headingColor);
    await expect(frame.locator('#article h2')).toHaveCSS('font-weight', expected.weight);
    await expect(frame.locator('body')).toHaveCSS('background-color', expected.background);
    await expect.poll(() => frame.locator('img').evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
    await frame.locator('body').evaluate(() => document.fonts.ready);
    expect(await frame.locator('body').evaluate(() => document.fonts.check('16px "DM Sans"'))).toBe(true);
    const geometry = await frame.locator('body').evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, overflow: [...document.querySelectorAll('*')].filter(element => element.getBoundingClientRect().right > innerWidth + 1).map(element => ({ tag: element.tagName, id: element.id, className: element.className, width: element.getBoundingClientRect().width, left: element.getBoundingClientRect().left })) }));
    expect(geometry.scrollWidth, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.width);
    await frame.locator('body').evaluate(element => {
      const script = document.createElement('script'); script.textContent = 'window.previewScriptExecuted=true'; element.append(script);
    });
    expect(await frame.locator('body').evaluate(() => !!window.previewScriptExecuted)).toBe(false);
    await page.screenshot({ path: test.info().outputPath('public-preview.png') });
    await page.locator('#pageLevelTabs').getByRole('tab',{name:'Edit',exact:true}).click();
    await expect(page.locator('.wiki-editor-preview')).toBeHidden();
    await expect(page.locator('#pageLevelTabs').getByRole('tab',{name:'View',exact:true})).toBeEnabled();
  });
}

for (const theme of ['dark', 'light']) test(`three public panes scroll independently with transient themed scrollbars in ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(theme => { localStorage.setItem('wiki-theme', theme); document.cookie = 'teralth_cookie_consent=accepted; path=/'; }, theme);
  const article = { ...documentPage, content: { en: '<h1>Long guide</h1>' + Array.from({ length: 70 }, (_, i) => '<h2>Section ' + (i + 1) + '</h2><p>' + 'Documentation text. '.repeat(25) + '</p>').join('') }, tags: ['Guide'], updated_at: '2026-11-28T12:00:00Z', updated_by_name: 'Editor' };
  await page.route('**/api/pages', route => route.fulfill({ json: { pages: [article], categories: [], homePageSlug: 'home', page: article, reactions: [] } }));
  await page.goto(origin); await expect(page.locator('#article h1')).toBeVisible();
  await expect(page.locator('#app')).toHaveClass(/public-columns/);
  const main = page.locator('#readingLayout'), right = page.locator('#toc .toc-inner'), left = page.locator('#sidebar');
  await left.locator('#navTree').evaluate(element => { for (let i = 0; i < 80; i++) { const row = document.createElement('p'); row.textContent = 'Navigation'; element.append(row); } });
  const rects = async () => ({ left: await left.boundingBox(), right: await page.locator('#toc').boundingBox(), header: await page.locator('.topbar').boundingBox() });
  const before = await rects();
  const contentBox = await main.boundingBox(), sectionScrollBox = await right.boundingBox();
  expect(contentBox.y).toBe(before.header.y + before.header.height);
  expect(sectionScrollBox.y).toBe(before.header.y + before.header.height);
  expect(contentBox.y + contentBox.height).toBe(700);
  expect(sectionScrollBox.y + sectionScrollBox.height).toBe(700);
  await main.evaluate(element => { element.style.scrollBehavior = 'auto'; });
  await main.focus(); await main.press('PageDown');
  await expect.poll(() => main.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(main).toHaveClass(/scroll-active/);
  let previousScroll = -1;
  await expect.poll(async () => {
    const current = await main.evaluate(element => element.scrollTop), stable = current === previousScroll;
    previousScroll = current; return stable;
  }).toBe(true);
  const initialMain = await main.evaluate(element => element.scrollTop);
  await left.hover(); await page.mouse.wheel(0, 500);
  await expect.poll(() => left.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(left).toHaveClass(/scroll-active/);
  expect(await main.evaluate(element => element.scrollTop)).toBe(initialMain);
  await right.hover(); await page.mouse.wheel(0, 600);
  await expect.poll(() => right.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  await expect(right).toHaveClass(/scroll-active/);
  const thumbColor = () => right.evaluate(element => CSS.supports('scrollbar-color', 'red transparent')
    ? getComputedStyle(element).scrollbarColor : getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor);
  const activeColor = await thumbColor();
  expect(activeColor).toBeTruthy();
  expect(activeColor).not.toMatch(/^rgba\(0, 0, 0, 0\)/);
  const activeBox = await right.boundingBox();
  await expect(right).not.toHaveClass(/scroll-active/, { timeout: 2500 });
  await expect.poll(thumbColor).toMatch(/^rgba\(0, 0, 0, 0\)/);
  expect(await right.boundingBox()).toEqual(activeBox);
  expect(await rects()).toEqual(before);
  await main.evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
  await expect(page.locator('.site-footer')).toBeInViewport();
  expect(await rects()).toEqual(before);
  const footer = await page.locator('.site-footer').boundingBox(), toc = await page.locator('#toc').boundingBox();
  expect(footer.x + footer.width).toBeLessThanOrEqual(toc.x);
  await page.screenshot({ path: test.info().outputPath('independent-panes.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#app')).not.toHaveClass(/public-columns/);
  expect(await page.locator('#toc').evaluate(element => element.parentElement.id)).toBe('readingLayout');
  await page.setViewportSize({ width: 1440, height: 700 });
  await expect(page.locator('#app')).toHaveClass(/public-columns/);
  await page.goto(origin + '/admin/pages');
  await page.locator('.edit-page').click();await expect(page.locator('#savePage')).toBeEnabled();
  await expect(page.locator('#toc')).toBeHidden();await expect(page.locator('.admin-editor-outline')).toBeVisible();
});

for (const [width, height] of [[1280, 500], [1440, 900], [390, 844]]) for (const theme of ['dark', 'light']) {
  test(`right rail remains reachable and follows article sections at ${width}x${height} in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(theme => { localStorage.setItem('wiki-theme', theme); document.cookie = 'teralth_cookie_consent=accepted; path=/'; }, theme);
    const article = { ...documentPage, content: { en: '<h1>Long guide</h1>' + Array.from({ length: 70 }, (_, i) => '<h2>Section ' + (i + 1) + '</h2><p>' + 'Documentation text. '.repeat(25) + '</p>').join('') }, tags: ['Guide', 'Setup', 'Reference'], updated_at: '2026-11-28T12:00:00Z', updated_by_name: 'Editor' };
    await page.route('**/api/pages', route => route.fulfill({ json: { pages: [article], categories: [], homePageSlug: 'home', page: article, reactions: [] } }));
    await page.goto(origin);
    const panel = page.locator('#toc .toc-inner'), lastEdited = page.locator('#lastEdited');
    await expect(lastEdited).toContainText('Editor');
    await expect(page.locator('#articleTags')).toContainText('Reference');
    if (width <= 940) {
      await expect(panel).toHaveCSS('overflow-y', 'visible');
      await lastEdited.scrollIntoViewIfNeeded();
      const box = await lastEdited.boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
    } else {
      const inner = await panel.boundingBox(), outer = await page.locator('#toc').boundingBox();
      expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
      await expect(panel).toHaveCSS('padding-bottom', '24px');
      await expect(panel).toHaveCSS('overflow-y', 'auto');
      const initialScroll = await page.locator('#readingLayout').evaluate(element => element.scrollTop);
      await panel.hover(); await page.mouse.wheel(0, 1500);
      await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      expect(await page.locator('#readingLayout').evaluate(element => element.scrollTop)).toBe(initialScroll);
      await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await expect.poll(async () => {
        const box = await panel.boundingBox(), last = await lastEdited.boundingBox();
        return last.y + last.height <= box.y + box.height + 1 && last.y >= box.y;
      }).toBe(true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await panel.evaluate(element => Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop))).toBeLessThanOrEqual(2);
      await page.locator('#article h2').nth(54).evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
      const active = page.locator('#tocLinks a[aria-current="location"]');
      await expect(active).toHaveText('Section 55');
      await expect.poll(() => active.evaluate(element => {
        const bounds = element.getBoundingClientRect(), box = element.closest('.toc-inner').getBoundingClientRect();
        return bounds.top >= box.top && bounds.bottom <= box.bottom;
      })).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const width of [390, 1440]) for (const theme of ['dark', 'light']) {
  test(`content table border ends at its last column at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => {
      localStorage.setItem('wiki-theme', theme);
      document.cookie = 'teralth_cookie_consent=accepted; path=/';
    }, theme);
    const small = '<table><thead><tr><th>Platform</th><th>Link</th></tr></thead><tbody><tr><td>Website</td><td>Docs</td></tr></tbody></table>';
    const wide = '<table><tbody><tr>' + Array.from({ length: 20 }, (_, i) => '<td>Column ' + i + '</td>').join('') + '</tr></tbody></table>';
    const article = { ...documentPage, content: { en: '<h1>Tables</h1>' + small + wide } };
    await page.route('**/api/pages', route => route.fulfill({ json: { pages: [article], categories: [], homePageSlug: 'home', page: article, reactions: [] } }));
    await page.route('**/api/admin/pages', route => route.fulfill({ json: { pages: [article], categories: [], homePageSlug: 'home' } }));
    await page.route('**/api/admin/pages/home', route => route.fulfill({ json: { page: article } }));
    await page.goto(origin);
    const table = page.locator('#article table').first();
    await expect(table).toBeVisible();
    const edgeGap = await table.evaluate(element => element.getBoundingClientRect().right - element.querySelector('tr:last-child > :last-child').getBoundingClientRect().right);
    expect(edgeGap).toBeGreaterThanOrEqual(0); expect(edgeGap).toBeLessThanOrEqual(2);
    const bounds = await table.boundingBox(), container = await page.locator('#article').boundingBox();
    expect(bounds.width).toBeLessThan(container.width - 10);
    const scrollable = page.locator('#article table').nth(1);
    expect(await scrollable.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
    await scrollable.evaluate(element => { element.scrollLeft = element.scrollWidth; });
    expect(await scrollable.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await table.screenshot({ path: test.info().outputPath('content-table.png') });
    await page.goto(origin + '/admin/pages');
    await page.locator('.edit-page').click();
    const editorTable = page.locator('#editContent table').first();
    await expect(editorTable).toBeVisible();
    const editorGap = await editorTable.evaluate(element => Math.abs(element.getBoundingClientRect().right - element.querySelector('tr:last-child > :last-child').getBoundingClientRect().right));
    expect(editorGap).toBeLessThanOrEqual(2);
  });
}

for (const width of [390, 1440]) {
  test(`production dashboard bypasses a stale unversioned CSS cache at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let staleRequests = 0;
    await page.route('**/styles.css', route => { staleRequests++; return route.fulfill({ contentType: 'text/css', body: 'body { color:red }' }); });
    await page.goto(`${origin}/admin/dashboard`);
    await expect(page.locator('.dashboard-metrics')).toHaveCSS('display', 'grid');
    await expect(page.locator('.admin-nav-group h2').first()).toHaveCSS('font-size', '10px');
    expect(staleRequests).toBe(0);
    expect(await page.locator('link[href*="/styles-"]').getAttribute('href')).toMatch(/\/styles-[a-f0-9]{16}\.css$/);
  });
}

for (const width of [390, 768, 1440]) {
  test(`bundled 404 fills the viewport without standalone error assets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route('**/error-screen.js', route => route.abort());
    await page.route('**/errors.css', route => route.abort());
    await page.route('**/api/pages', route => route.fulfill({ json: {
      pages: [], categories: [], homePageSlug: null, page: null, reactions: [],
    } }));
    await page.goto(`${origin}/production-errors`);
    const screen = page.locator('body > #pageErrorScreen.tx-error-screen');
    await expect(screen).toBeVisible();
    await expect(screen).not.toHaveClass(/not-found-page/);
    await expect(screen).toHaveCSS('border-top-width', '0px');
    await expect(screen).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(screen.locator('.error-accessible-copy')).toHaveText('404, page not found.');
    const box = await screen.boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width, height: 900 });
    const copy = await screen.locator('.copy-container').boundingBox();
    expect(Math.abs(copy.x + copy.width / 2 - width / 2)).toBeLessThan(2);
    expect(Math.abs(copy.y + copy.height / 2 - 450)).toBeLessThan(2);
    await expect(page.locator('#app')).toBeHidden();
    await expect(screen.getByRole('button', { name: 'Replay animation' })).toBeVisible();
    const back = screen.getByRole('link', { name: 'Go back' });
    await expect(back).toHaveAttribute('href', '/');
    const backBox = await back.boundingBox();
    const messageBox = await screen.locator('.error-copy').boundingBox();
    expect(backBox.y).toBeGreaterThan(messageBox.y + messageBox.height);
    expect(Math.abs(backBox.x + backBox.width / 2 - width / 2)).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.route('**/api/pages', route => route.fulfill({ json: {
      pages: [documentPage], categories: [], homePageSlug: 'home', page: documentPage, reactions: [],
    } }));
    await back.click();
    await expect(page.locator('#article h1')).toHaveText('Home');
    await expect(page.locator('#pageErrorScreen')).toHaveCount(0);
  });
}

for (const width of [390, 768, 1440]) {
  for (const theme of ['dark', 'light']) {
    test(`404 covers the whole viewport at ${width}px in ${theme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('wiki-theme', value), theme);
      await page.route('**/api/pages', route => route.fulfill({ json: {
        pages: [], categories: [], homePageSlug: null, page: null, reactions: [],
      } }));
      await page.goto(origin);
      const screen = page.locator('body > #pageErrorScreen');
      await expect(screen).toBeVisible();
      await expect(page.locator('#app')).toBeHidden();
      const box = await screen.boundingBox();
      expect(box.x).toBe(0);
      expect(box.y).toBe(0);
      expect(box.width).toBe(width);
      expect(box.height).toBeGreaterThanOrEqual(900);
      await expect(screen).toHaveCSS('background-color', 'rgb(0, 0, 0)');
      await expect(screen.locator('.error-accessible-copy')).toHaveText('404, page not found.');
      await expect(screen.getByRole('link')).toBeVisible();
      await expect(screen.getByRole('button', { name: 'Replay animation' })).toBeVisible();
      await expect(screen.locator('.handle')).toHaveCSS('background-color', 'rgb(255, 229, 0)');
      await expect.poll(() => screen.locator('.error-char:not(.is-visible)').count()).toBe(0);
      await screen.getByRole('button', { name: 'Replay animation' }).click();
      expect(await screen.locator('.error-char:not(.is-visible)').count()).toBeGreaterThan(0);
    });
  }
}

test('fatal errors use the full-screen terminal and disable background controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route('**/api/config', route => route.fulfill({ status: 500, json: { error: 'Server error', code: 'TEST_FAILURE' } }));
  await page.goto(origin);
  const screen = page.locator('#fatalBox.tx-error-screen');
  await expect(screen).toBeVisible();
  await expect(screen.locator('.error-accessible-copy')).toHaveText('500, an error occurred.');
  await expect(page.locator('#app')).toHaveAttribute('inert', '');
  const box = await screen.boundingBox();
  expect(box.width).toBe(390);
  expect(box.height).toBeGreaterThanOrEqual(800);
});

test('error animation supports reduced motion, wrapped text and keyboard replay', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${origin}/errors/500.html`);
  const screen = page.locator('.tx-error-screen');
  await expect(screen.locator('.error-accessible-copy')).toHaveText('500, internal server error.');
  await expect(screen.locator('.error-char:not(.is-visible)')).toHaveCount(0);
  await expect(screen.locator('.handle')).toHaveCSS('animation-name', 'none');
  const copy = await screen.locator('.copy-container').boundingBox();
  expect(copy.x).toBeGreaterThanOrEqual(0);
  expect(copy.x + copy.width).toBeLessThanOrEqual(320);
  await screen.getByRole('button', { name: 'Replay animation' }).focus();
  await page.keyboard.press('Enter');
  await expect(screen.locator('.error-char:not(.is-visible)')).toHaveCount(0);
});

test('spoilers are closed by default, work with keyboard, and reveal headings from the outline', async ({ page }) => {
  const content = '<h1>Home</h1><details class="wiki-spoiler"><summary><i class="spoiler-icon fa-solid fa-eye-slash"></i><span class="spoiler-title">Reveal</span></summary><div class="spoiler-body"><h2>Hidden heading</h2><p><strong>Secret</strong></p><div class="hint success"><span class="hint-body">Success</span></div><div class="code-block"><div class="code-block-heading"><span class="code-format-label" data-language="text">Text</span></div><pre><code>hello</code></pre></div></div></details>';
  await page.route('**/api/pages', route => route.fulfill({ json: {
    pages: [documentPage], categories: [], homePageSlug: 'home',
    page: { ...documentPage, content: { en: content } }, reactions: [],
  } }));
  await page.goto(origin);
  await page.locator('#globalLoader').waitFor({ state: 'hidden' });
  const spoiler = page.locator('#article .wiki-spoiler');
  await expect(spoiler).not.toHaveAttribute('open');
  await expect(spoiler.locator('.spoiler-body')).toBeHidden();
  await spoiler.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(spoiler.locator('.spoiler-body')).toBeVisible();
  await expect(spoiler.locator('.spoiler-icon')).toHaveClass(/fa-eye(?:\s|$)/);
  await page.keyboard.press('Enter');
  await expect(spoiler.locator('.spoiler-body')).toBeHidden();
  await page.locator('#tocLinks').getByText('Hidden heading').click();
  await expect(spoiler.locator('.spoiler-body')).toBeVisible();
});

test('startup requests translations concurrently and fetches English only once', async ({ page }) => {
  let configPending = false, overlapping = false, englishRequests = 0;
  await page.route('**/api/config', async route => {
    configPending = true;
    await new Promise(resolve => setTimeout(resolve, 250));
    configPending = false;
    await route.continue();
  });
  await page.route('**/languages/language_en.json', async route => {
    englishRequests++;
    overlapping ||= configPending;
    await route.continue();
  });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  expect(overlapping).toBe(true);
  expect(englishRequests).toBe(1);
});

test('spoiler stays usable on mobile in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const content = '<h1>Home</h1><details class="wiki-spoiler"><summary><i class="spoiler-icon fa-solid fa-eye-slash"></i><span class="spoiler-title">Reveal details</span></summary><div class="spoiler-body"><p>Hidden content</p></div></details>';
  await page.route('**/api/pages', route => route.fulfill({ json: {
    pages: [documentPage], categories: [], homePageSlug: 'home',
    page: { ...documentPage, content: { en: content } }, reactions: [],
  } }));
  await page.goto(origin);
  const spoiler = page.locator('#article .wiki-spoiler');
  await spoiler.locator('summary').click();
  await expect(spoiler.locator('.spoiler-body')).toBeVisible();
  await page.locator('#themeToggle').click();
  await expect(spoiler.locator('.spoiler-body')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('code blocks share the spoiler surface in dark and light themes', async ({ page }) => {
  const content = '<h1>Home</h1><details class="wiki-spoiler"><summary>Reveal</summary><div class="spoiler-body">Hidden</div></details><div class="code-block"><div class="code-block-heading"><span class="code-format-label">Text</span></div><pre><code>hello</code></pre></div>';
  await page.route('**/api/pages', route => route.fulfill({ json: {
    pages: [documentPage], categories: [], homePageSlug: 'home',
    page: { ...documentPage, content: { en: content } }, reactions: [],
  } }));
  await page.goto(origin);
  await expect(page.locator('.article .code-block')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/wiki-mode/);
  const surfaceStyles = () => page.evaluate(() => {
    const style = selector => {
      const element = document.querySelector(selector);
      const computed = getComputedStyle(element);
      return [computed.borderRadius, computed.borderColor, computed.backgroundColor];
    };
    return [style('.wiki-spoiler'), style('.article .code-block')];
  });
  await expect.poll(surfaceStyles).toEqual([
    ['12px', 'rgb(39, 39, 39)', 'rgb(17, 17, 17)'],
    ['12px', 'rgb(39, 39, 39)', 'rgb(17, 17, 17)'],
  ]);
  await page.locator('#themeToggle').click();
  await expect.poll(async () => (await surfaceStyles())[0][1]).toBe('rgb(222, 222, 222)');
  const light = await surfaceStyles();
  expect(light[0]).toEqual(light[1]);
});

for (const width of [1440, 1024, 940, 390]) {
  test(`header controls work and align at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin);
    await expect(page.locator('#article h1')).toBeVisible();
    const account = page.locator('#accountLink');
    await expect(account).toBeVisible();
    const header = await page.locator('.topbar').boundingBox();
    const accountBox = await account.boundingBox();
    expect(accountBox.x + accountBox.width).toBeLessThanOrEqual(width - 8);
    expect(accountBox.y).toBeGreaterThanOrEqual(8);
    expect(accountBox.y + accountBox.height).toBeLessThan(header.y + header.height);

    await account.click();
    await expect(page.locator('#userMenu')).toBeVisible();
    await account.click();
    await expect(page.locator('#userMenu')).toBeHidden();
    if (width > 940) {
      await page.locator('#tocLinks a').last().click();
      await expect(page.locator('#article h2')).toBeInViewport();
    }
    await account.click();
    await page.locator('[data-user-action="admin"]').click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.locator('body')).not.toHaveClass(/wiki-mode/);
  });
}

test('site identity stays above the workspace picker in the public sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  const desktopBrand = page.locator('.wiki-sidebar-brand');
  await expect(desktopBrand.locator('.brand-name')).toHaveText('Teralth Wiki');
  await expect(desktopBrand.locator('.brand-mark')).toBeVisible();
  const brandHit = await desktopBrand.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return { hit: target === element || element.contains(target), rect: rect.toJSON(), target: target?.outerHTML?.slice(0, 240) };
  });
  expect(brandHit.hit).toBe(true);
  await expect(page.locator('#spaceCurrentName')).toHaveText('Documentation');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#mobileDocsBrand')).toBeHidden();
  await page.locator('#openSidebar').click();
  await expect(desktopBrand).toBeVisible();
  await expect(page.locator('#spaceDropdownButton')).toBeVisible();
  await expect(page.locator('#spaceCurrentName')).toHaveText('Documentation');
});

test('public header links occupy the reading navbar on desktop and mobile', async ({ page }) => {
  await page.route('**/api/config', async route => {
    const response = await route.fetch();
    const config = await response.json();
    config.headerLinks = [
      { id: 'internal', url: '/guide', external: false, titles: { en: 'Guide' } },
      { id: 'external', url: 'https://example.test/docs', external: true, titles: { en: 'More docs' } },
    ];
    await route.fulfill({ response, json: config });
  });
  await page.goto(origin);
  const nav = page.locator('#headerLinks');
  await expect(page.locator('#article h1')).toBeVisible();
  await expect(nav).toBeVisible();
  await expect(page.locator('#breadcrumbs')).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Guide' })).toHaveAttribute('href', '/guide');
  await expect(nav.getByRole('link', { name: 'More docs' })).toHaveAttribute('target', '_blank');
  await expect(nav.getByRole('link', { name: 'More docs' })).toHaveAttribute('rel', 'noopener noreferrer');
  const guide = nav.getByRole('link', { name: 'Guide' });
  await guide.hover();
  await expect(guide).toHaveCSS('border-radius', '10px');
  await expect(guide).toHaveCSS('padding-left', '12px');
  await expect(guide).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');

  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('#brand')).toBeHidden();
    const navBox = await nav.boundingBox(), headerBox = await page.locator('.topbar').boundingBox();
    expect(navBox.x).toBeGreaterThanOrEqual(headerBox.x);
    expect(navBox.x + navBox.width).toBeLessThanOrEqual(headerBox.x + headerBox.width);
    expect(navBox.width).toBeGreaterThan(0);
  }
});

test('header works without a visible table of contents and in the light theme', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  await page.locator('#themeToggle').click();
  await page.locator('#toc').evaluate(element => { element.hidden = true; });
  await page.locator('#accountLink').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#userMenu')).toBeVisible();
  await page.locator('[data-user-action="admin"]').click();
  await expect(page).toHaveURL(/\/admin$/);
});

test('documentation spaces has its own admin section, separate from general settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  await page.locator('#accountLink').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-user-action="admin"]').click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('#adminNavigation')).toBeVisible();
  await page.locator('#adminNavigation [data-tab="spaces"]').click();
  await expect(page).toHaveURL(/\/admin\/spaces$/);
  await expect(page.locator('#spaceRows')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Spaces', level: 1 })).toBeVisible();
  await page.locator('#adminNavigation [data-tab="settings"]').click();
  await expect(page).toHaveURL(/\/admin\/settings$/);
  await expect(page.locator('#spaceRows')).toHaveCount(0);
  await expect(page.locator('#saveSettings')).toBeVisible();
});

for (const width of [1440, 390]) {
  test(`navigation remains fixed over the reading pane while it scrolls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin);
    await expect(page.locator('#article h1')).toBeVisible();
    const header = page.locator('.topbar');
    await expect(header).toHaveCSS('position', 'fixed');
    const before = await header.boundingBox();
    const left = width > 940 ? await page.locator('#sidebar').evaluate(el => el.getBoundingClientRect().width) : 0;
    expect(before.x).toBe(left);
    expect(before.width).toBe(width - left);
    await page.locator('#article').evaluate(element => { element.style.minHeight = '1600px'; });
    await page.locator('#readingLayout').evaluate(element => { element.scrollTop = 500; });
    await expect.poll(() => page.locator('#readingLayout').evaluate(element => element.scrollTop)).toBeGreaterThan(300);
    await expect(page.locator('body')).not.toHaveClass(/wiki-scrolled/);
    const after = await header.boundingBox();
    expect(after.y).toBe(0);
    expect(after.x).toBe(left);
    expect(after.width).toBe(width - left);
    await expect(page.locator('#brand')).toBeHidden();
    await page.locator('#readingLayout').evaluate(element => { element.scrollTop = 0; });
    await expect.poll(async () => (await header.boundingBox()).y).toBe(0);
    await expect.poll(async () => (await header.boundingBox()).width).toBe(width - left);
  });
}

test('documentation uses a neutral near-black palette in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  const colors = async () => page.evaluate(() => {
    const color = (selector, property) => getComputedStyle(document.querySelector(selector))[property];
    return {
      sidebar: color('#sidebar', 'backgroundColor'),
      surface: getComputedStyle(document.querySelector('.shell'), '::before').backgroundColor,
      activeBackground: color('.nav-link.active', 'backgroundColor'),
      activeBackgroundImage: color('.nav-link.active', 'backgroundImage'),
      activeText: color('.nav-link.active', 'color'),
      article: color('#article', 'color'),
      title: color('#article h1', 'color'),
    };
  });
  await expect(page.locator('body')).toHaveClass(/wiki-mode/);
  await expect.poll(colors).toMatchObject({
    sidebar: 'rgb(17, 17, 17)',
    surface: 'rgb(9, 9, 9)',
    activeBackground: 'rgba(0, 0, 0, 0)',
    activeText: 'rgb(250, 250, 250)',
    article: 'rgb(250, 250, 250)',
    title: 'rgb(250, 250, 250)',
  });
  expect((await colors()).activeBackgroundImage).toContain('linear-gradient');
  await page.locator('#themeToggle').click();
  await expect(page.locator('body')).toHaveClass(/light/);
  await expect.poll(colors).toMatchObject({
    sidebar: 'rgb(250, 250, 250)',
    surface: 'rgb(255, 255, 255)',
    activeBackground: 'rgba(0, 0, 0, 0)',
    activeText: 'rgb(24, 24, 27)',
    article: 'rgb(36, 39, 44)',
    title: 'rgb(36, 39, 44)',
  });
  expect((await colors()).activeBackgroundImage).toContain('linear-gradient');
});

test('light theme keeps the independent reading and outline columns aligned', async ({ page }) => {
  await page.setViewportSize({ width: 1326, height: 594 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  const shellGrid = () => page.locator('.shell').evaluate(element => {
    const columns = getComputedStyle(element).gridTemplateColumns.split(/\s+(?![^()]*\))/);
    const reader = document.querySelector('#readingLayout').getBoundingClientRect();
    return { columnCount: columns.length, columns, readerLeft: reader.left, readerRight: reader.right,
      outlineLeft:document.querySelector('#toc').getBoundingClientRect().left,shellRight:element.getBoundingClientRect().right,documentWidth: document.documentElement.scrollWidth };
  });
  expect((await shellGrid()).columnCount).toBe(3);
  await page.locator('#themeToggle').click();
  const light = await shellGrid();
  expect(light.columnCount, JSON.stringify(light)).toBe(3);
  expect(light.readerRight, JSON.stringify(light)).toBeLessThanOrEqual(light.outlineLeft+1);expect(light.shellRight).toBeGreaterThanOrEqual(1325);
  expect(light.documentWidth).toBeLessThanOrEqual(1326);
});

test('category separators have no background in either public theme', async ({ page }) => {
  await page.route('**/api/pages', route => route.fulfill({ json: {
    pages: [documentPage],
    categories: [{ id: 2, parent_id: null, names: { en: 'A' }, icon: 'fa-folder', is_open: true }],
    homePageSlug: 'home', page: documentPage, reactions: [], myReaction: '',
  } }));
  await page.goto(origin);
  const category = page.locator('#navTree .nav-group-title');
  const activePage = page.locator('#navTree .nav-link.active');
  await expect(category).toContainText('A');
  await expect(activePage).toBeVisible();
  await expect(category).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await category.hover();
  await expect(category).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.locator('#themeToggle').click();
  await expect(category).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(activePage).toHaveCSS('background-image', /linear-gradient/);
});

test('nested section navigation expands, supports keyboard use, and filters matching pages', async ({ page }) => {
  const nestedPage = {
    ...documentPage,
    id: 2,
    slug: 'nested-guide',
    titles: { en: 'Getting started guide' },
    category_id: 12,
  };
  await page.route('**/api/pages', route => route.fulfill({ json: {
    pages: [documentPage, nestedPage],
    categories: [
      { id: 10, parent_id: null, names: { en: 'Guides' }, icon: 'fa-folder', is_open: true },
      { id: 11, parent_id: 10, names: { en: 'Nested' }, icon: 'fa-folder', is_open: false },
      { id: 12, parent_id: 11, names: { en: 'Advanced' }, icon: 'fa-folder', is_open: true },
    ],
    homePageSlug: 'home', page: documentPage, reactions: [], myReaction: '',
  } }));
  await page.goto(origin);

  const nested = page.locator('#navTree .nav-group[data-category="11"]');
  const nestedToggle = nested.locator(':scope > .accordion-heading > .nav-group-title');
  const pageLink = page.locator('#navTree .nav-link[data-slug="nested-guide"]');
  await expect(pageLink).toBeHidden();
  await nestedToggle.focus();
  await page.keyboard.press('Enter');
  await expect(nestedToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(pageLink).toBeVisible();
  await expect(pageLink).toHaveAttribute('href', /nested-guide/);

  await nestedToggle.press('Enter');
  await expect(pageLink).toBeHidden();
  await page.locator('#searchTrigger').click();
  await page.locator('#searchInput').fill('Getting started guide');
  await expect(pageLink).toBeVisible();
  await expect(pageLink).toHaveAttribute('href', /nested-guide/);
});

test('table of contents skips the first H1 and highlights the current section with text and a dot only', async ({ page }) => {
  await page.goto(origin);
  const toc = page.locator('#tocLinks');
  const active = toc.locator('a.active');
  await expect(active).toHaveCount(0);
  const state = async (link) => link.evaluate(element => ({
    background: getComputedStyle(element).backgroundColor,
    weight: getComputedStyle(element).fontWeight,
    marker: getComputedStyle(element, '::before').content,
    markerBackground: getComputedStyle(element, '::before').backgroundColor,
  }));
  await toc.getByText('Getting started').hover();
  await expect(toc.getByText('Getting started')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.locator('#themeToggle').click();
  await expect(active).toHaveCount(0);
  const nextHeading = page.locator('#article h2').first();
  await nextHeading.evaluate(element => {
    const spacer = document.createElement('div');
    spacer.style.height = '1000px';
    element.after(spacer);
  });
  await nextHeading.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const nextActive = toc.locator('a.active');
  await expect(nextActive).toContainText('Getting started');
  await expect(nextActive).toHaveCSS('font-weight', '700');
  expect(await state(nextActive)).toMatchObject({
    background: 'rgba(0, 0, 0, 0)',
    weight: '700',
    marker: '""',
  });
  expect((await state(nextActive)).markerBackground).not.toBe('rgba(0, 0, 0, 0)');
});

test('fixed public navbar is opaque so scrolled headings cannot show through it', async ({ page }) => {
  await page.goto(origin);
  const header = page.locator('.topbar');
  await page.locator('#article').evaluate(element => { element.style.minHeight = '1600px'; });
  await page.locator('#readingLayout').evaluate(element => { element.scrollTop = 300; });
  await expect.poll(() => page.locator('#readingLayout').evaluate(element => element.scrollTop)).toBeGreaterThan(100);
  await expect(header).toHaveCSS('position', 'fixed');
  const alpha = await header.evaluate(element => {
    const color = getComputedStyle(element).backgroundColor;
    return color.match(/rgba?\([^/]+(?:\/\s*([\d.]+))?\)/)?.[1] ?? '1';
  });
  expect(alpha).toBe('1');
});

for (const width of [1440, 800, 390]) {
  test(`reader pane scrolls to footer without moving the sidebar at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted; path=/'; });
    await page.goto(origin);
    await expect(page.locator('#article h1')).toBeVisible();
    const short = await page.evaluate(() => {
      const footer = document.querySelector('.site-footer').getBoundingClientRect();
      const support = document.querySelector('#supportCard').getBoundingClientRect();
      return {
        bottom: footer.bottom,
        supportBottom: support.bottom,
        footerTop: footer.top,
      };
    });
    expect(short.bottom).toBeGreaterThan(0);
    if (width > 940) expect(short.supportBottom).toBeLessThanOrEqual(900);
    await page.locator('#article').evaluate(element => { element.style.minHeight = '2200px'; });
    await page.locator('#readingLayout').evaluate(element => { element.scrollTop = 500; });
    await expect.poll(() => page.locator('#readingLayout').evaluate(element => element.scrollTop)).toBeGreaterThan(300);
    const header = await page.locator('.topbar').boundingBox();
    expect(Math.abs(header.y)).toBeLessThan(1);
    const reader = await page.locator('#readingLayout').boundingBox();
    expect(reader.y).toBe(header.y + header.height);
    expect(reader.y + reader.height).toBe(900);
    if (width > 940) {
      const support = await page.locator('#supportCard').boundingBox();
      expect(support.y).toBeGreaterThanOrEqual(0);
      expect(support.y + support.height).toBeLessThanOrEqual(900);
    }
    await page.locator('#accountLink').click();
    await expect(page.locator('#userMenu')).toBeVisible();
    await page.locator('#accountLink').click();
    await page.locator('#themeToggle').click();
    await expect(page.locator('body')).toHaveClass(/light/);
    await page.locator('#readingLayout').evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
    if (width > 940) {
      const bottom = await page.evaluate(() => {
        const footer = document.querySelector('.site-footer').getBoundingClientRect();
        const support = document.querySelector('#supportCard').getBoundingClientRect();
        return { footerTop: footer.top, supportTop: support.top, supportBottom: support.bottom };
      });
      expect(bottom.supportTop).toBeGreaterThanOrEqual(0);
      expect(bottom.supportBottom).toBeLessThanOrEqual(900);
    }
  });
}

test('sidebar and reading columns scroll independently with long navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  await page.locator('#navTree').evaluate(element => {
    for (let i = 0; i < 50; i++) element.append(document.createElement('p'));
    for (const child of element.querySelectorAll('p')) child.textContent = 'Navigation';
  });
  const reading = page.locator('#readingLayout');
  const before = await reading.evaluate(element => element.scrollTop);
  expect(await page.locator('#sidebar').evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await page.locator('#sidebar').evaluate(element => { element.scrollTop = 300; });
  await expect.poll(() => page.locator('#sidebar').evaluate(element => element.scrollTop)).toBeGreaterThan(100);
  expect(await reading.evaluate(element => element.scrollTop)).toBe(before);
  await page.locator('#sidebar').evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(page.locator('#supportCard')).toBeInViewport();
});

for (const width of [1440, 1326, 1024, 800, 390, 320, 280]) {
  test(`reactions finish before the footer and remain usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1326 ? 594 : 640 });
    await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted; path=/'; });
    await page.route('**/api/pages/1/reactions', async route => {
      const { mood } = route.request().postDataJSON();
      const current = page.__reactionMood || '';
      const next = current === mood ? '' : mood;
      page.__reactionMood = next;
      await route.fulfill({ json: {
        reactions: next ? [{ mood: next, count: 1 }] : [],
        myReaction: next,
      } });
    });
    await page.route('**/api/pages', route => route.fulfill({ json: {
      pages: [documentPage], categories: [], homePageSlug: 'home',
      page: { ...documentPage, content: { en: '<h1>Welcome to your wiki</h1><p>This space is ready to document your projects. Choose a section on the left or sign in to edit.</p><h2>Getting started</h2><p>Use the administration panel to create pages, translate content, and configure documentation spaces.</p>' } },
      reactions: [], myReaction: '',
    } }));
    await page.goto(origin);
    await expect(page.locator('#article h1')).toBeVisible();
    await expect(page.locator('#reactions')).toBeVisible();
    const geometry = await page.evaluate(() => {
      const reactions = document.querySelector('#reactions').getBoundingClientRect();
      const footer = document.querySelector('.site-footer').getBoundingClientRect();
      return {
        reactionBottom: reactions.bottom,
        footerTop: footer.top,
        reactionTop: reactions.top,
        mainBottom: document.querySelector('.main-column').getBoundingClientRect().bottom,
        mainHeight: document.querySelector('.main-column').getBoundingClientRect().height,
        mainScrollHeight: document.querySelector('.main-column').scrollHeight,
        articleWrap: document.querySelector('#articleWrap').getBoundingClientRect().toJSON(),
        gridRows: getComputedStyle(document.querySelector('#readingLayout')).gridTemplateRows,
        readingScrollHeight: document.querySelector('#readingLayout').scrollHeight,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    expect(geometry.footerTop, JSON.stringify(geometry)).toBeGreaterThanOrEqual(geometry.reactionBottom - 1);
    expect(geometry.documentWidth).toBeLessThanOrEqual(width);
    await page.locator('#themeToggle').click();
    const lightGeometry = await page.evaluate(() => ({
      reactionBottom: document.querySelector('#reactions').getBoundingClientRect().bottom,
      footerTop: document.querySelector('.site-footer').getBoundingClientRect().top,
      documentWidth: document.documentElement.scrollWidth,
    }));
    expect(lightGeometry.footerTop, JSON.stringify(lightGeometry)).toBeGreaterThanOrEqual(lightGeometry.reactionBottom - 1);
    expect(lightGeometry.documentWidth).toBeLessThanOrEqual(width);

    const happy = page.locator('.reaction-buttons [data-mood="happy"]');
    await expect(page.locator('.reaction-buttons button')).toHaveCount(3);
    const touchTargetsFit = await page.locator('.reaction-buttons button').evaluateAll((buttons, viewportWidth) =>
      buttons.every(button => {
        const box = button.getBoundingClientRect();
        return box.height >= 40 && box.left >= 0 && box.right <= viewportWidth;
      }), width);
    expect(touchTargetsFit).toBe(true);
    await happy.click();
    await expect(happy).toHaveClass(/selected/);
    await expect(happy.locator('span')).toHaveText('1');
    await expect(page.locator('.Toastify__toast').last()).toContainText('Reaction submitted.');
    await happy.click();
    await expect(happy).not.toHaveClass(/selected/);
    await expect(happy.locator('span')).toHaveText('0');
    await expect(page.locator('.Toastify__toast').last()).toContainText('Reaction submitted.');
  });
}

for (const width of [1440, 800, 390]) {
  test(`footer follows the content pane at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(origin);
    await expect(page.locator('#article h1')).toBeVisible();
    const positions = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const footer = rect('.site-footer'), main = rect('.main-column'), toc = rect('#toc'), theme = rect('#themeToggle'), account = rect('#accountLink');
      return { footerLeft: footer.left, footerRight: footer.right, footerTop: footer.top,
        mainBottom: main.bottom, tocBottom: toc.bottom, themeRight: theme.right, accountLeft: account.left };
    });
    const sidebarWidth = width > 940 ? (width > 1180 ? 238 : 250) : 0;
    const readingBounds = await page.locator('#readingLayout').evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right - (element.offsetWidth - element.clientWidth) };
    });
    expect(positions.footerLeft).toBe(sidebarWidth);
    expect(positions.footerRight).toBe(readingBounds.right);
    expect(positions.footerTop).toBeGreaterThanOrEqual(positions.mainBottom - 1);
    if (width <= 940) expect(positions.footerTop).toBeGreaterThanOrEqual(positions.tocBottom - 1);
    expect(positions.themeRight).toBeLessThanOrEqual(positions.accountLeft);
    await expect(page.locator('#footerCopyright')).toContainText(`© ${new Date().getFullYear()} Teralth Wiki`);
    await expect(page.locator('#footerContent')).toHaveText('Documentation');
    await page.locator('#acceptCookies').click({ timeout: 5000 });
    await page.locator('#readingLayout').evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
    const visibility = await page.evaluate(() => {
      const copyright = document.querySelector('#footerCopyright');
      const footerContent = document.querySelector('#footerContent');
      const language = document.querySelector('#languageButton');
      const rect = element => element.getBoundingClientRect();
      const visibleAtCenter = element => {
        const box = rect(element);
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return { visible: top === element || element.contains(top), covering: top?.outerHTML.slice(0, 160), box: box.toJSON() };
      };
      const content = rect(footerContent), button = rect(language);
      return {
        copyrightVisible: visibleAtCenter(copyright),
        contentVisible: visibleAtCenter(footerContent),
        contentOverlapsLanguage: content.left < button.right && content.right > button.left &&
          content.top < button.bottom && content.bottom > button.top,
      };
    });
    expect(visibility.copyrightVisible.visible, JSON.stringify(visibility.copyrightVisible)).toBe(true);
    expect(visibility.contentVisible.visible, JSON.stringify(visibility.contentVisible)).toBe(true);
    expect(visibility.contentOverlapsLanguage).toBe(false);
    await page.locator('#languageButton').click({ timeout: 5000 });
    await expect(page.locator('#languageMenu')).toBeVisible();
  });
}

test('footer copyright and custom content remain visible when the language changes', async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Teralth Wiki', sidebarLabel: 'Custom footer' },
    spaces: [{ slug: 'main', name: 'Documentation' }], languages: ['en', 'es'], captcha: { enabled: false },
  } }));
  await page.addInitScript(() => localStorage.setItem('wiki-language', 'es'));
  await page.goto(origin);
  await expect(page.locator('#article')).toBeVisible();
  await expect(page.locator('#footerCopyright')).toContainText(`© ${new Date().getFullYear()} Teralth Wiki`);
  await expect(page.locator('#footerContent')).toHaveText('Custom footer');
  await page.locator('#languageButton').click();
  await expect(page.locator('#languageMenu [data-lang="es"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#languageMenu [data-lang="en"]').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('wiki-language'))).toBe('en');
  await expect(page.locator('#footerCopyright')).toContainText(`© ${new Date().getFullYear()} Teralth Wiki`);
  await expect(page.locator('#footerContent')).toHaveText('Custom footer');
});

test('success toast uses React-Toastify styling at bottom right and dismisses automatically', async ({ page }) => {
  await page.route('**/api/pages/1/reactions', route => route.fulfill({ json: { reactions: [{ mood: 'happy', count: 1 }], myReaction: 'happy' } }));
  await page.goto(origin);
  await page.locator('#acceptCookies').click();
  await page.evaluate(() => {
    window.__toastEnterObserved = false;
    const record = value => {
      if (String(value || '').includes('Toastify__slide-enter--bottom-right'))
        window.__toastEnterObserved = true;
    };
    window.__toastAnimationObserver = new MutationObserver(records => {
      for (const mutation of records) {
        record(mutation.oldValue);
        if (mutation.target instanceof Element) record(mutation.target.className);
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          record(node.className);
          node.querySelectorAll('.Toastify__toast').forEach(toast => record(toast.className));
        }
      }
    });
    window.__toastAnimationObserver.observe(document.body, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true,
    });
  });
  await page.locator('[data-mood="happy"]').click();
  const toast = page.locator('.Toastify__toast').last();
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Reaction submitted.');
  const dismiss = toast.locator('.Toastify__close-button');
  await expect(dismiss).toHaveAttribute('aria-label', 'Dismiss notification');
  await page.evaluate(() => { document.documentElement.lang = 'es'; });
  await expect(dismiss).toHaveAttribute('aria-label', 'Cerrar notificación');
  const box = await toast.boundingBox(), viewport = page.viewportSize();
  expect(box.x).toBeGreaterThan(viewport.width / 2);
  expect(box.y).toBeGreaterThan(viewport.height / 2);
  expect(box.height).toBeGreaterThanOrEqual(64);
  await expect(toast).toHaveClass(/Toastify__toast--success/);
  await expect(toast).toHaveClass(/Toastify__toast-theme--colored/);
  await expect.poll(() => page.evaluate(() => window.__toastEnterObserved)).toBe(true);
  await expect(toast).toHaveCSS('border-radius', '6px');
  await expect(toast).toHaveCSS('background-color', 'rgb(7, 188, 12)');
  await expect(toast).toHaveCount(0, { timeout: 5000 });
  await page.evaluate(() => window.__toastAnimationObserver.disconnect());
});

test('sign-in button is clickable for visitors', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({
    json: { user: null, csrfToken: 'test' },
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin);
  await expect(page.locator('#article h1')).toBeVisible();
  await page.locator('#accountLink').click();
  await expect(page).toHaveURL(/\/login\?next=/);
});
