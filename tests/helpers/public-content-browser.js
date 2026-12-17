import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {startPublicProfileServer} from './public-profile-server.cjs';
import fixtureContent from './public-content.cjs';
export function registerPublicContentTests() {
// Mermaid plus Axe is deliberately exercised one page at a time. Keep the
// complete checks without multiplying full document renderers in CI workers.
test.describe.configure({mode:'default'});
let fixture;
test.beforeAll(async()=>{fixture=await startPublicProfileServer();});
test.afterAll(async()=>{await fixture?.close();});
async function open(page,width,theme){
 await page.setViewportSize({width,height:1000});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(theme=>{if(window.top!==window)return;localStorage.setItem('txwiki.theme',theme);document.cookie='teralth_cookie_consent=accepted;path=/';},theme);
 await page.route('**/languages/language_*.json',route=>route.fulfill({json:require('../../languages/language_en.json')}));
 const doc={id:1,slug:'content',titles:{en:'Content'},content:{en:fixtureContent.html}};
 await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages:[doc],page:doc,categories:[],reactions:[]}}));
 await page.route('**/test-image.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#527a99"/><text x="20" y="50" fill="white">Test image</text></svg>'}));
 await page.route('https://www.youtube-nocookie.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Local video</title><main><h1>Video</h1><p>Local video fixture</p></main></html>'}));
 await page.route('**/api/page-embed/1**',route=>route.fulfill({json:{page:{id:1,slug:'content',title:'Embedded public page',excerpt:'Public excerpt only.',image:'/test-image.svg'}}}));
 await page.route('**/api/diagram/plantuml',route=>route.fulfill({json:{svg:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><title>PlantUML fixture</title><text x="10" y="50">Alice to Bob</text></svg>'}}));
 await page.goto(fixture.origin);
 const body = page.getByRole('article');
 await expect(body.getByRole('tab', { name: 'Windows' })).toBeVisible();
 await expect(body.locator('.katex')).toBeVisible();
 const mermaid = body.getByRole('img', { name: 'Mermaid', exact: true }).locator('svg').first();
 await expect(mermaid).toBeVisible({ timeout: 15000 });
 await expect(mermaid.getByText('Start', { exact: true })).toBeVisible();
 await expect(mermaid.locator('.node rect').first()).not.toHaveCSS('stroke', 'none');
 await expect(mermaid.locator('.flowchart-link').first()).not.toHaveCSS('stroke', 'none');
 await expect(body.locator('.wiki-page-embed')).toContainText('Public excerpt only.');
 await body.locator('iframe').evaluate(frame => frame.loading = 'eager');
 await expect(body.frameLocator('iframe').getByRole('heading', { name: 'Video', exact: true })).toBeVisible();
 return body;
}
for(const width of [320,390,768,1440])for(const theme of ['light','dark'])test(`all saved content components render with the current public theme at ${width}px ${theme}`,async({page,browserName})=>{
 test.setTimeout(60000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const article=await open(page,width,theme);
 // Run the complete accessibility ruleset in Chromium. All engines retain
 // the same rendering, keyboard, responsive and lifecycle assertions below.
 // Firefox on Windows crashes inside Axe's evaluation of this large fixture.
 if (browserName === 'chromium') {
   const audit = await new AxeBuilder({ page }).include('article').analyze();
   expect(audit.violations.filter(item => item.impact === 'critical')).toEqual([]);
 }
 await expect(article.locator('strong').first()).toHaveCSS('font-weight', '700');
 await expect(article.locator('em').first()).toHaveCSS('font-style', 'italic');
 await expect(article.locator('ol[start="3"]')).toHaveCSS('list-style-type', 'upper-roman');
 await expect(article.locator('td[style]')).toHaveCSS('text-align', 'right');
 await expect(article.locator('p[style*="text-align"]')).toHaveCSS('text-align', 'center');
 await expect(article.locator('.wiki-card-grid').first()).toHaveCSS('display', 'grid');
 await expect(article.locator('.wiki-steps')).toHaveCSS('display', 'grid');
 await expect(article.getByRole('checkbox', { name: 'Reader task', exact: true })).toBeEnabled();
 await expect(article.getByRole('textbox', { name: 'Server', exact: true })).toBeVisible();
 await expect(article.getByRole('img', { name: 'PlantUML', exact: true })).toContainText('Alice to Bob');
 await expect(article).not.toContainText('INTERNAL CONTENT MUST NEVER');
 await expect(page.locator('.tox')).toHaveCount(0);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 expect(errors).toEqual([]);
 await page.screenshot({ path: test.info().outputPath('published-blocks.png'), animations: 'disabled' });
});
test('public content interactions survive theme and language updates without duplicated controls',async({page})=>{
 test.setTimeout(60000);
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.lastCopiedContent=value;}}}));
 await page.route('**/api/config', async route => {
   const response = await route.fetch();
   const config = await response.json();
   await route.fulfill({ response, json: { ...config, languages: ['en', 'es'] } });
 });
 const article=await open(page,1440,'dark');
 await article.getByRole('button', { name: 'Copy', exact: true }).first().click();
 expect(await page.evaluate(() => window.lastCopiedContent)).toBe('const active = true;');
 const tabs = article.locator('.wiki-tabs');
 await tabs.getByRole('tab', { name: 'Linux' }).click();
 await expect(tabs.getByText('Linux instructions.')).toBeVisible();
 await tabs.getByRole('tab', { name: 'Linux' }).press('ArrowLeft');
 await expect(tabs.getByText('Windows instructions.')).toBeVisible();
 await article.getByRole('tab', { name: 'config.yml' }).click();
 await expect(article.getByText('enabled: true', { exact: true }).filter({ visible: true })).toBeVisible();
 const task = article.getByRole('checkbox', { name: 'Reader task', exact: true });
 await task.check();
 await page.reload();
 await expect(task).toBeChecked();
 const variable = article.getByRole('textbox', { name: 'Server', exact: true });
 await variable.fill('wiki.test');
 await expect(article).toContainText('Connect to wiki.test.');
 await article.locator('[data-spoiler]').getByRole('button').click();
 await expect(article.getByText('Private answer', { exact: true })).toBeVisible();
 await article.locator('[data-gallery="grid"]').getByRole('button').first().click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
 await expect(page.getByRole('dialog')).toHaveCount(0);
 await expect(article.locator('[data-countdown]')).toContainText('Finished');
 await page.getByRole('button', { name: /Switch to .* theme/ }).click();
 await page.getByRole('button', { name: /^Language:/ }).click();
 await page.getByRole('menuitemradio', { name: 'Español', exact: true }).click();
 await expect(page.locator('html')).toHaveAttribute('lang', 'es');
 await expect(article.locator('.wiki-tabs').getByRole('tablist')).toHaveCount(1);
 await expect(variable).toHaveValue('wiki.test');
 await expect(task).toBeChecked();
});
test('ordinary public text does not download optional content libraries',async({page})=>{
 const loaded=[];page.on('request',request=>loaded.push(new URL(request.url()).pathname));
 await open(page,1440,'light');
 loaded.length=0;
 const doc={id:1,slug:'content',titles:{en:'Text only'},content:{en:'<h1>Text only</h1><p>Simple content.</p>'}};
 await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages:[doc],page:doc,categories:[],reactions:[]}}));
 await page.reload();await expect(page.getByRole('article')).toContainText('Text only');
 expect(loaded.some(url=>/\/vendor\/(?:prism\/|wiki\/(?:math|diagram)\.min(?:-[a-f0-9]+)?\.js)/.test(url))).toBe(false);
});

test('configured navigation pages render their fallback content without a wiki sidebar', async ({page}) => {
 const id = 'e09993b9-33c9-4a3b-a4a9-d06770e63d4a';
 const url = '/navigation/' + id;
 await page.route('**/api/config', route => route.fulfill({json:{
  site:{name:'Wiki'}, spaces:[{slug:'main',name:'Docs'}], languages:['en','es'],
  languageCatalog:[{code:'en',enabled:true},{code:'es',enabled:true,fallback:true}],
  headerLinks:[{url,titles:{es:'Equipo'}}],
 }}));
 await page.route('**/api/navigation/' + id, route => route.fulfill({json:{
  page:{slug:id,titles:{es:'Equipo'},content:{es:'<h2>Conoce al equipo</h2><p>Contenido público.</p>'}},
  pages:[], categories:[],
 }}));
 await page.goto(fixture.origin + url);
 await expect(page.getByRole('article')).toContainText('Contenido público.');
 await expect(page.getByTestId('wiki-navigation-scroll')).toHaveCount(0);
 if (page.viewportSize().width < 1024) {
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('link',{name:'Equipo'})).toBeVisible();
 }
});
}
