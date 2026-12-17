import { registerEditorRuntime } from './helpers/editor-runtime.js';
import { test, expect, firefox } from '@playwright/test';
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
  app.get(/^\/errors\/([45]\d{2})\.html$/, (req,res) => require('../scripts/error-pages').sendErrorPage(res, Number(req.params[0])));
  // Exercise the same bundled JS/CSS as production, including terminal errors.
  app.use(publicScripts, publicStaticOnly);
  app.get(['/', '/home'], sendPublicHtml('index.html'));
  app.get(/^\/admin(?:\/.*)?$/, sendPublicHtml('index.html'));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

// The Lovable migration replaces the retired shell; these checks exercise the
// new composition with the same public APIs and publication/privacy boundaries.
async function publicFixture(page, {long=false, empty=false, widgets=false, table=false, anonymous=false, anchors=false}={}) {
  const content = '<h1>Home</h1><p>Documentation.</p>' +
    (anchors ? '<p><a href="#help">Jump to help</a></p>' : '') +
    (long ? Array.from({length:70},(_,i)=>`<h2>Section ${i+1}</h2><p>${'Documentation text. '.repeat(20)}</p>`).join('') : '<h2>Getting started</h2><h3>Configure</h3>') +
    (anchors ? '<div id="help"><p>Help anchor.</p><a href="/#section-40">Back to section 40</a></div>' : '') +
    (widgets ? '<details><summary>Details</summary><h2>Hidden heading</h2><p>Nested content.</p></details><pre><code>const safe = true;</code></pre><section class="wiki-tabs"><section class="wiki-tab"><h3>Windows</h3><div>Windows text</div></section><section class="wiki-tab"><h3>Linux</h3><div>Linux text</div></section></section>' : '') +
    (table ? '<table><tr><th>A</th><th>B</th></tr><tr><td>One</td><td>Two</td></tr></table><table><tr>'+Array.from({length:25},(_,i)=>`<td>Column ${i}</td>`).join('')+'</tr></table>' : '');
  const doc = {...documentPage, content:{en:content,es:content},tags:['Guide','Reference'],updated_at:'2026-12-04T12:00:00Z',updated_by:1,updated_by_name:'Editor'};
  const pages = empty ? [] : [doc, {id:2,slug:'next',titles:{en:'Next page'}}, ...(long ? Array.from({length:80},(_,i)=>({id:i+10,slug:'page-'+i,titles:{en:'Navigation '+i}})) : [])];
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Teralth Wiki',sidebarLabel:'Custom footer'},languages:['en','es'],languageCatalog:[],spaces:[{slug:'main',name:'Documentation'},{slug:'guide',name:'Guide'}],headerLinks:[{url:'https://example.test/help',titles:{en:'Help',es:'Ayuda'}}],captcha:{enabled:false}}}));
  if(anonymous)await page.route('**/api/auth/me',route=>route.fulfill({json:{user:null,csrfToken:'test'}}));
  await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages,categories:[],homePageSlug:'home',page:empty?null:doc,reactions:[],myReaction:null}}));
  await page.route('**/api/pages/1/reactions',route=>route.fulfill({json:{reactions:[{mood:route.request().postDataJSON().mood,count:1}],myReaction:route.request().postDataJSON().mood}}));
  await page.route('**/api/search?*',route=>{
    const q=new URL(route.request().url()).searchParams.get('q')||'';
    return route.fulfill({json:{tags:['Guide','Reference'],results:q?[{slug:'home',title:'Home',excerpt:'Documentation.'}]:[]}});
  });
  return doc;
}
const article = page => page.getByRole('article');
const reading = page => page.getByTestId('wiki-reading-scroll');
const search = page => page.getByRole('dialog').getByRole('combobox');
async function openOutline(page, width) {
  if (width < 1280) await article(page).locator('summary').filter({ hasText: 'On this page' }).click();
  return width >= 1280 ? page.getByTestId('wiki-outline-scroll') : article(page).locator('details').first();
}

for (const width of [320, 390, 768, 1024, 1440]) for (const theme of ['light', 'dark']) {
  test(`public layout and separate scroll regions at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => { localStorage.setItem('wiki-theme',theme); document.cookie='teralth_cookie_consent=accepted;path=/'; }, theme);
    const assets = [];
    page.on('request', request => { if (['stylesheet', 'script'].includes(request.resourceType())) assets.push(new URL(request.url()).pathname); });
    await publicFixture(page, { long: true });
    await page.goto(origin);
    await expect(article(page)).toBeVisible();
    expect(assets.some(url => /^\/(?:styles\.css|legacy-app|legacy-shell|account-auth)/.test(url))).toBe(false);
    await expect(page.locator('.tox')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.locator('html')).toHaveCSS('overflow-y', /^(hidden|clip)$/);
    const header = page.getByRole('banner'), before = await header.boundingBox();
    await reading(page).evaluate(node => node.scrollTop = node.scrollHeight);
    expect(await reading(page).evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollTop)).toBe(0);
    await expect(page.getByRole('contentinfo')).toBeInViewport();
    expect(await header.boundingBox()).toEqual(before);
    if (width >= 1280) {
      const left = page.getByTestId('wiki-navigation-scroll'), right = page.getByTestId('wiki-outline-scroll');
      const leftBox = await left.boundingBox(), rightBox = await right.boundingBox();
      expect(leftBox.y).toBeCloseTo(before.y + before.height, 0);
      expect(rightBox.y).toBeCloseTo(before.y + before.height, 0);
      const top = await reading(page).evaluate(node => node.scrollTop);
      await left.evaluate(node => node.scrollTop = 300);
      expect(await reading(page).evaluate(node => node.scrollTop)).toBe(top);
      await right.evaluate(node => node.scrollTop = node.scrollHeight);
      await expect(right.getByRole('link', { name: 'Editor' })).toBeInViewport();
    }
    await page.screenshot({ path: test.info().outputPath('public-layout.png') });
  });
}

for (const width of [390, 1440]) {
  test(`fragment navigation scrolls only the article at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted;path=/'; });
    await publicFixture(page, { long: true, anchors: true });
    await page.goto(origin);
    await expect(article(page)).toBeVisible();
    const header = page.getByRole('banner');
    const initialHeader = await header.boundingBox();
    const initialReader = await reading(page).boundingBox();
    const expectStableFrame = async () => {
      expect(await header.boundingBox()).toEqual(initialHeader);
      expect(await reading(page).boundingBox()).toEqual(initialReader);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    };

    await page.getByRole('link', { name: 'Jump to help' }).click();
    await expect(page).toHaveURL(/#help$/);
    await expect(page.locator('#help')).toBeInViewport();
    await expect(page.locator('#help')).toBeFocused();
    await expectStableFrame();

    await page.getByRole('link', { name: 'Back to section 40' }).click();
    await expect(page).toHaveURL(/#section-40$/);
    await expect(page.locator('#section-40')).toBeInViewport();
    await expectStableFrame();

    await page.goBack();
    await expect(page).toHaveURL(/#help$/);
    await expect(page.locator('#help')).toBeInViewport();
    await expectStableFrame();
    await page.goForward();
    await expect(page.locator('#section-40')).toBeInViewport();

    await page.goto(origin + '/#section-20');
    await expect(page.locator('#section-20')).toBeInViewport();
    await expectStableFrame();
    await page.reload();
    await expect(page.locator('#section-20')).toBeInViewport();
    await expectStableFrame();

    await reading(page).evaluate(node => { node.scrollTop = 0; });
    const outline = await openOutline(page, width);
    await outline.getByRole('link', { name: 'Section 45', exact: true }).click();
    await expect(page).toHaveURL(/#section-45$/);
    await expect(page.locator('#section-45')).toBeInViewport();
    await expectStableFrame();
  });
}

for (const width of [390, 1440]) for (const theme of ['light','dark']) {
  test(`outline, tags and author remain reachable at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
    await publicFixture(page, { long: true });
    await page.goto(origin);
    const toc = await openOutline(page, width);
    await toc.getByRole('link', { name: 'Section 70', exact: true }).click();
    await expect(article(page).getByRole('heading', { name: 'Section 70' })).toBeInViewport();
    const reopened = width < 1280 ? await openOutline(page, width) : toc;
    await expect(reopened.getByRole('link', { name: 'Editor' })).toHaveAttribute('href', '/profile/1');
    await reopened.getByRole('button', { name: /Guide/i }).click();
    await expect(search(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test(`small tables fit and wide tables scroll at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
    await publicFixture(page, { table: true });
    await page.goto(origin);
    const small = article(page).locator('table').first();
    await expect(small).toBeVisible();
    expect(await small.evaluate(table => Math.abs(table.getBoundingClientRect().right - table.querySelector('tr:last-child > :last-child').getBoundingClientRect().right))).toBeLessThanOrEqual(2);
    const wide = article(page).locator('.tx-scroll-x').filter({has:page.locator('table')}).last();
    expect(await wide.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
  test(`feedback saves all moods at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
    await publicFixture(page);
    await page.goto(origin);
    for (const name of ['This was helpful', 'It was okay', "This didn't help"]) {
      const button = article(page).getByRole('button', { name: `${name}:` });
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
    }
  });
  test(`rich content exposes safe interactive blocks at ${width}px in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
    await publicFixture(page, { widgets: true });
    await page.goto(origin);
    const details = article(page).locator('details').filter({has:page.getByText('Details',{exact:true})}).last();
    await details.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open', '');
    const tabs = article(page).getByRole('tablist');
    await tabs.getByRole('tab', { name: 'Linux' }).click();
    await expect(article(page).getByRole('tabpanel', { name: 'Linux' })).toBeVisible();
    await expect(article(page).getByRole('tabpanel', { name: 'Windows' })).toBeHidden();
    await expect(article(page).locator('pre')).toContainText('const safe = true;');
    await expect(article(page).getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
  });
}

test('the public header offers genuine account and admin destinations', async ({ page }) => {
  await publicFixture(page);
  await page.goto(origin);
  await expect(article(page)).toBeVisible();
  const toggle = page.getByRole('button', { name: /switch to (light|dark) theme/i });
  const initial = await page.locator('html').evaluate(node => node.classList.contains('dark'));
  await toggle.click();
  expect(await page.locator('html').evaluate(node => node.classList.contains('dark'))).toBe(!initial);
  await page.getByRole('button', { name: /Language:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Español' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('link', { name: /Ayuda/ })).toBeVisible();
});

test('search cancels cleanly and selects the latest response with Enter', async ({ page }) => {
  await publicFixture(page);
  await page.goto(origin);
  await expect(article(page)).toBeVisible();
  await page.keyboard.press('Control+k');
  await search(page).fill('Home');
  await expect(page.getByRole('option')).toContainText('Home');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await search(page).fill('Home');
  await expect(page.getByRole('option')).toContainText('Home');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(origin + '/home');
});

test('empty wiki remains navigable for an anonymous session', async ({ page }) => {
  await publicFixture(page, { anonymous: true, empty: true });
  await page.goto(origin);
  await expect(page.getByText(/space doesn.t have any pages|no pages yet/i).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
});

test('unexpected backend failure shows the local error screen without server markup', async ({ page }) => {
  await page.route('**/api/config', route => route.fulfill({ status: 500, json: { error: '<img src=x onerror=alert(1)>' } }));
  await page.goto(origin);
  await expect(page.getByRole('heading')).toBeVisible();
  await expect(page.getByText('5xx', { exact: true })).toBeVisible();
  await expect(page.locator('main img')).toHaveCount(0);
});

test('public page content meets accessibility checks without loading the panel design', async ({ page, browserName }, testInfo) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const audit = async target => {
    await publicFixture(target);
    await target.goto(origin);
    await expect(article(target)).toBeVisible();
    return new AxeBuilder({ page: target }).include('main').setLegacyMode(browserName === 'firefox').analyze();
  };
  if (browserName !== 'firefox' || process.platform !== 'win32') {
    expect((await audit(page)).violations).toEqual([]);
    return;
  }
  test.setTimeout(60_000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const browser = await firefox.launch();
    try {
      const isolated = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' });
      expect((await audit(isolated)).violations).toEqual([]);
      return;
    } catch (error) {
      if (attempt === 2 || !String(error).includes('Page crashed')) throw error;
      testInfo.annotations.push({type:'browser-recovery',description:'Firefox closed its content process during the axe audit.'});
    } finally {
      await browser.close();
    }
  }
});

test('error pages respect reduced motion and fit a 320px viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const response = await page.goto(origin + '/errors/500.html');
  expect(response.status()).toBe(500);
  await expect(page.getByText('5xx', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go back' })).toHaveAttribute('href', '/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
