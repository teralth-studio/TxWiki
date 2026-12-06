import { registerEditorRuntime } from './helpers/editor-runtime.js';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'path';
import { publicScripts, publicStaticOnly, sendPublicHtml, preparePublicAssets } from '../scripts/public-scripts.js';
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
  await preparePublicAssets();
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
  app.get('/', sendPublicHtml('index.html'));
  app.get(/^\/admin(?:\/.*)?$/, sendPublicHtml('index.html'));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
}, 120_000);

test.afterAll(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

// The Lovable migration replaces the retired shell; these checks exercise the
// new composition with the same public APIs and publication/privacy boundaries.
async function publicFixture(page, {long=false, empty=false, widgets=false, table=false, anonymous=false}={}) {
  const content = '<h1>Home</h1><p>Documentation.</p>' +
    (long ? Array.from({length:70},(_,i)=>`<h2>Section ${i+1}</h2><p>${'Documentation text. '.repeat(20)}</p>`).join('') : '<h2>Getting started</h2><h3>Configure</h3>') +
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
async function openOutline(page,width) {
  if(width<1100)await page.locator('.mobile-wiki-bar').getByRole('button',{name:'On this page',exact:true}).click();
  await expect(page.locator('.toc')).toBeVisible();
}

for(const width of [320,390,768,1024,1440])for(const theme of ['light','dark']){
  test(`Lovable public layout and separate panes at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({width,height:900});await page.addInitScript(theme=>{localStorage.setItem('wiki-theme',theme);document.cookie='teralth_cookie_consent=accepted;path=/';},theme);
    const assets=[];page.on('request',request=>{if(request.resourceType()==='stylesheet'||request.resourceType()==='script')assets.push(new URL(request.url()).pathname);});
    await publicFixture(page,{long:true});await page.goto(origin);await expect(page.locator('#article h1')).toHaveText('Home');
    expect(assets.some(url=>/\/(?:styles(?:-[a-f0-9]+)?\.css|legacy-app|legacy-shell|account-auth)/.test(url))).toBe(false);
    await expect(page.locator('#pageLevelTabs,#pageEditor,.tox')).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const main=page.locator('.reading-panel.scroll-panel'),header=page.locator('.topbar'),before=await header.boundingBox();
    await main.evaluate(node=>node.scrollTo({top:node.scrollHeight,behavior:'instant'}));await expect(page.locator('.page-footer')).toBeInViewport();expect(await header.boundingBox()).toEqual(before);
    if(width>=1100){
      const left=page.locator('.sidebar.scroll-panel'),right=page.locator('.toc.scroll-panel'),leftBox=await left.boundingBox(),rightBox=await right.boundingBox();
      expect(leftBox.y).toBeCloseTo(before.y+before.height,0);expect(rightBox.y).toBeCloseTo(before.y+before.height,0);
      const top=await main.evaluate(node=>node.scrollTop);await left.evaluate(node=>node.scrollTop=300);expect(await main.evaluate(node=>node.scrollTop)).toBe(top);
      await right.evaluate(node=>node.scrollTop=node.scrollHeight);await expect(page.locator('#lastEdited')).toBeInViewport();
      expect(await left.boundingBox()).toEqual(leftBox);expect(await right.boundingBox()).toEqual(rightBox);
    }
    await page.screenshot({path:test.info().outputPath('lovable-layout.png')});
  });
}

for(const width of [390,1440])for(const theme of ['light','dark']){
  test(`Lovable outline, tags and author remain reachable at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({width,height:800});await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);await publicFixture(page,{long:true});await page.goto(origin);
    await openOutline(page,width);const last=page.locator('.toc-list button').last();await last.scrollIntoViewIfNeeded();await last.click();
    await expect(page.locator('#article h2').last()).toBeInViewport();
    await openOutline(page,width);await page.locator('.toc').evaluate(node=>node.scrollTop=node.scrollHeight);await expect(page.locator('#lastEdited')).toContainText('Editor');await expect(page.locator('#lastEdited a')).toHaveAttribute('href','/profile/1');
    await page.locator('.toc .tag').first().click();await expect(page.getByRole('dialog',{name:'Search documentation'})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test(`Lovable tables fit their final column and wide tables scroll at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({width,height:850});await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);await publicFixture(page,{table:true});await page.goto(origin);
    const small=page.locator('#article table').first();await expect(small).toBeVisible();
    expect(await small.evaluate(table=>Math.abs(table.getBoundingClientRect().right-table.querySelector('tr:last-child > :last-child').getBoundingClientRect().right))).toBeLessThanOrEqual(2);
    const wide=page.locator('#article .table-scroll').last();expect(await wide.evaluate(node=>node.scrollWidth>node.clientWidth)).toBe(true);await wide.evaluate(node=>node.scrollLeft=node.scrollWidth);expect(await wide.evaluate(node=>node.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
  test(`Lovable feedback stays before the footer and saves all moods at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({width,height:850});await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);await publicFixture(page);await page.goto(origin);
    for(const mood of ['happy','neutral','sad']){const button=page.locator(`[data-mood=${mood}]`);await button.click();await expect(button).toHaveAttribute('aria-pressed','true');await expect(button).toContainText('1');}
    const feedback=await page.locator('.feedback').boundingBox(),footer=await page.locator('.page-footer').boundingBox();expect(feedback.y+feedback.height).toBeLessThanOrEqual(footer.y+1);await expect(page.locator('.page-footer')).toContainText('Custom footer');await expect(page.locator('.page-footer')).toContainText(/Site loaded in \d+\.\d{2}s/);
    const toast=page.locator('.production-toast');await expect(toast).toBeVisible();const box=await toast.boundingBox();expect(box.x+box.width).toBeLessThanOrEqual(width);expect(box.y).toBeGreaterThan(400);await expect(toast.locator('progress')).toHaveCount(0);await expect(toast).toHaveCount(0,{timeout:3500});
  });
  test(`Lovable rich content preserves safe interactive blocks at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({width,height:850});await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);await publicFixture(page,{widgets:true});await page.goto(origin);
    const details=page.locator('#article details');await expect(details).not.toHaveAttribute('open','');await details.locator('summary').focus();await page.keyboard.press('Enter');await expect(details).toHaveAttribute('open','');
    const tabs=page.locator('#article .wiki-tabs');await tabs.getByRole('tab',{name:'Linux',exact:true}).click();await expect(tabs.locator('.wiki-tab').last()).toBeVisible();await expect(tabs.locator('.wiki-tab').first()).toBeHidden();
    await expect(page.locator('#article pre')).toContainText('const safe = true;');await expect(page.locator('#article [data-copy-document-code]')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('Lovable header changes language and theme, and exposes authorized account links',async({page})=>{
  await publicFixture(page);await page.goto(origin);await expect(page.locator('#article')).toBeVisible();const before=await page.locator('body').evaluate(node=>node.classList.contains('light'));await page.locator('#themeToggle').click();expect(await page.locator('body').evaluate(node=>node.classList.contains('light'))).toBe(!before);
  await page.locator('#languageButton').click();await page.locator('#languageMenu [data-lang=es]').click();await expect(page.locator('html')).toHaveAttribute('lang','es');await expect(page.locator('.top-links')).toContainText('Ayuda');
  await page.locator('#accountLink').click();await expect(page.locator('#userMenu a[href="/admin"]')).toBeVisible();await expect(page.locator('#userMenu a[href="/settings/settings"]')).toBeVisible();await expect(page.locator('#userMenu .account-signout')).toBeVisible();
});
test('Lovable public search supports keyboard selection, cancellation and empty results',async({page})=>{
  await publicFixture(page);await page.goto(origin);await expect(page.locator('#article')).toBeVisible();await page.keyboard.press('ControlOrMeta+k');const dialog=page.getByRole('dialog',{name:'Search documentation'});await expect(dialog).toBeVisible();await expect(page.locator('#searchInput')).toBeFocused();await page.locator('#searchInput').fill('Home');await expect(page.locator('.search-result')).toHaveCount(1);await expect(page.locator('.search-result')).toHaveAttribute('href','/home');await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');await page.locator('#searchInput').fill('');await page.keyboard.press('Enter');await expect(page).toHaveURL(origin+'/');await expect(page.locator('.search-result')).toHaveCount(0);
});
test('Lovable search waits for the latest response before Enter navigates',async({page})=>{
  await publicFixture(page);await page.route('**/api/search?*',async route=>{await new Promise(resolve=>setTimeout(resolve,300));await route.fulfill({json:{results:[{slug:'home',title:'Home'}],tags:[]}});});await page.goto(origin);await expect(page.locator('#article')).toBeVisible();await page.keyboard.press('ControlOrMeta+k');await page.locator('#searchInput').fill('Home');await page.keyboard.press('Enter');await expect(page).toHaveURL(origin+'/home');
});
test('Lovable keeps anonymous sign-in and public-page failures usable',async({page})=>{
  await publicFixture(page,{anonymous:true,empty:true});await page.goto(origin);await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();await expect(page.locator('.topbar')).toBeVisible();await page.locator('#accountLink').click();await expect(page).toHaveURL(/\/login\?next=/);
});
test('Lovable startup failure gives a retry without exposing server markup',async({page})=>{
  await page.route('**/api/config',route=>route.fulfill({status:500,json:{error:'<img src=x onerror=alert(1)>'}}));await page.goto(origin);await expect(page.getByRole('heading',{name:'Could not load the site'})).toBeVisible();await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();await expect(page.locator('.empty-state img')).toHaveCount(0);
});
test('Lovable public shell is accessible and never downloads the retired design',async({page})=>{
  const assets=[];page.on('request',request=>assets.push(new URL(request.url()).pathname));await publicFixture(page);await page.goto(origin);await expect(page.locator('#article')).toBeVisible();await page.locator('#article h1').click();
  const {default:AxeBuilder}=await import('@axe-core/playwright');const audit=await new AxeBuilder({page}).analyze();expect(audit.violations).toEqual([]);
  expect(assets.some(url=>/^\/(?:legacy-|styles\.css|public-profile\.js|profile-ui\.js)/.test(url))).toBe(false);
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
