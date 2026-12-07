import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {startPublicProfileServer} from './helpers/public-profile-server.cjs';
import fixtureContent from './helpers/public-content.cjs';
// Mermaid plus Axe is deliberately exercised one page at a time. Keep the
// complete checks without multiplying full document renderers in CI workers.
test.describe.configure({mode:'default'});
let fixture;
test.beforeAll(async()=>{fixture=await startPublicProfileServer();});
test.afterAll(async()=>{await fixture?.close();});
async function open(page,width,theme){
 await page.setViewportSize({width,height:1000});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(theme=>{localStorage.setItem('wiki-theme',theme);document.cookie='teralth_cookie_consent=accepted;path=/';},theme);
 await page.route('**/languages/language_*.json',route=>route.fulfill({json:require('../languages/language_en.json')}));
 const doc={id:1,slug:'content',titles:{en:'Content'},content:{en:fixtureContent.html}};
 await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages:[doc],page:doc,categories:[],reactions:[]}}));
 await page.route('**/test-image.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#527a99"/><text x="20" y="50" fill="white">Test image</text></svg>'}));
 await page.route('https://www.youtube-nocookie.com/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><title>Local video</title><main><h1>Video</h1><p>Local video fixture</p></main></html>'}));
 await page.route('**/api/page-embed/1**',route=>route.fulfill({json:{page:{id:1,slug:'content',title:'Embedded public page',excerpt:'Public excerpt only.',image:'/test-image.svg'}}}));
 await page.route('**/api/diagram/plantuml',route=>route.fulfill({json:{svg:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><title>PlantUML fixture</title><text x="10" y="50">Alice to Bob</text></svg>'}}));
 await page.goto(fixture.origin);await expect(page.locator('.wiki-tabs-nav')).toBeVisible();
 await expect(page.locator('.katex')).toBeVisible();
 await expect(page.locator('[data-diagram=mermaid] svg')).toBeVisible();
 await expect(page.locator('.wiki-page-embed')).toContainText('Public excerpt only.');
 await page.locator('.wiki-iframe iframe').evaluate(frame=>frame.loading='eager');
 await expect(page.frameLocator('.wiki-iframe iframe').getByRole('heading',{name:'Video',exact:true})).toBeVisible();
 return page.locator('.document-content');
}
for(const width of [320,390,768,1440])for(const theme of ['light','dark'])test(`all saved content components render with the current public theme at ${width}px ${theme}`,async({page,browserName})=>{
 test.setTimeout(60000);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const article=await open(page,width,theme);
 // Run the complete accessibility ruleset in Chromium. All engines retain
 // the same rendering, keyboard, responsive and lifecycle assertions below.
 // Firefox on Windows crashes inside Axe's evaluation of this large fixture.
 if(browserName==='chromium'){
  const audit=await new AxeBuilder({page}).include('.document-content').analyze();
  expect(audit.violations.map(item=>({id:item.id,nodes:item.nodes.map(node=>({target:node.target,summary:node.failureSummary}))}))).toEqual([]);
 }
 const style=selector=>article.locator(selector).first().evaluate(node=>{const s=getComputedStyle(node);return{weight:s.fontWeight,style:s.fontStyle,decoration:s.textDecorationLine,size:parseFloat(s.fontSize),list:s.listStyleType,display:s.display,columns:s.gridTemplateColumns,position:s.position,color:s.color};});
 expect(Number((await style('strong')).weight)).toBeGreaterThanOrEqual(700);
 expect((await style('em')).style).toBe('italic');expect((await style('u')).decoration).toContain('underline');expect((await style('s')).decoration).toContain('line-through');
 expect((await style('ul')).list).toBe('disc');expect((await style('ol')).list).toBe('decimal');
 await expect(article.locator('ol[start="3"]')).toHaveCSS('list-style-type','upper-roman');
 await expect(article.locator('td[style]')).toHaveCSS('text-align','right');
 await expect(article.locator('td[style]')).toHaveCSS('padding','12px');
 expect((await style('h4')).size).toBeGreaterThan((await style('h6')).size);
 await expect(article.locator('span[style*="font-family"]')).toHaveCSS('font-size','24px');
 await expect(article.locator('p[style*="text-align"]')).toHaveCSS('text-align','center');
 await expect(article.locator('h2[style*="text-align"]')).toHaveCSS('text-align','right');
 await expect(article.getByText('Indented paragraph',{exact:true})).toHaveCSS('padding-left','40px');
 expect((await style('.wiki-card-grid')).display).toBe('grid');
 const cards=await article.locator('.wiki-card-grid > a').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
 if(width<680)expect(cards[1].y).toBeGreaterThan(cards[0].y);else expect(cards[1].x).toBeGreaterThan(cards[0].x);
 const defaultCards=await article.locator('.wiki-card-grid:not([data-columns]) > a').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
 if(width<680){
  expect(defaultCards[1].y).toBeGreaterThan(defaultCards[0].y);
  expect(await article.getByText('Deeply indented paragraph',{exact:true}).evaluate(node=>parseFloat(getComputedStyle(node).paddingLeft))).toBeLessThan(100);
 }
 expect((await style('.wiki-steps')).display).toBe('grid');
 await expect(article.locator('.wiki-step').first()).toHaveCSS('padding-inline-start','42px');
 const points=article.locator('.wiki-hotspots [data-hotspot-x]');await expect(points.first()).toHaveCSS('position','absolute');
 await expect(article.locator('[data-reader-tasks] input')).toBeEnabled();
 await expect(article.locator('.wiki-variable-control input')).toBeVisible();
 await expect(article.locator('.wiki-code-markers').first()).toBeVisible();
 expect((await article.locator('[data-badge=success]').first().evaluate(node=>getComputedStyle(node).color))).not.toBe((await article.locator('[data-badge=error]').first().evaluate(node=>getComputedStyle(node).color)));
 await expect(article.locator('[data-diagram=plantuml] svg')).toContainText('Alice to Bob');
 await expect(article.locator('pre > code.language-javascript .token.keyword').first()).toBeAttached();
 await expect(article.locator('.wiki-code-group [data-copy-document-code]')).toHaveCount(0);
 await expect(article).not.toContainText('INTERNAL CONTENT MUST NEVER');
 await expect(page.locator('#pageEditor,.tox,#pageLevelTabs')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 expect(await article.evaluate(node=>node.scrollWidth)).toBeLessThanOrEqual(await article.evaluate(node=>node.clientWidth));
 expect(errors).toEqual([]);
 for(const selector of ['h1','.wiki-card-grid','.wiki-code-group','.wiki-steps','.wiki-gallery[data-gallery=grid]','.wiki-before-after','.wiki-hotspots','.wiki-variables']){
  const node=article.locator(selector).first();await node.scrollIntoViewIfNeeded();await page.screenshot({path:test.info().outputPath(selector.replace(/[^a-z0-9]/gi,'_')+'.png'),animations:'disabled'});
 }
});
test('public content interactions survive theme and language updates without duplicated controls',async({page})=>{
 test.setTimeout(60000);
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.lastCopiedContent=value;}}}));
 const article=await open(page,1440,'dark');
 await article.locator('pre').filter({hasText:'Bare code sample'}).getByRole('button',{name:'Copy code',exact:true}).click();
 expect(await page.evaluate(()=>window.lastCopiedContent)).toBe('Bare code sample');
 await article.locator('pre').filter({hasText:'const active = true;'}).getByRole('button',{name:'Copy code',exact:true}).click();
 expect(await page.evaluate(()=>window.lastCopiedContent)).toBe('const active = true;');
 const tabs=article.locator('.wiki-tabs');await tabs.getByRole('tab',{name:'Linux'}).click();await expect(tabs.getByText('Linux instructions.')).toBeVisible();
 await tabs.getByRole('tab',{name:'Linux'}).press('ArrowLeft');await expect(tabs.getByText('Windows instructions.')).toBeVisible();
 const group=article.locator('.wiki-code-group').first();await group.getByRole('tab',{name:'config.yml'}).click();await expect(group.locator('.wiki-code-file:visible')).toContainText('enabled: true');
 const task=article.locator('[data-reader-tasks] input');await task.check();await page.reload();await expect(task).toBeChecked();
 await article.locator('[data-spoiler] button').click();await expect(article.getByText('Private answer',{exact:true})).toBeVisible();
 const variable=article.locator('.wiki-variable-control input');await variable.fill('wiki.test');await expect(article).toContainText('Connect to wiki.test.');
 await article.locator('.wiki-gallery[data-gallery=grid] img').first().click();await expect(page.getByRole('dialog',{name:'Image viewer'})).toBeVisible();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
 const compare=article.locator('.wiki-compare-slider');await compare.fill('80');await expect(compare).toHaveAttribute('aria-valuetext','80%');
 const glossary=article.locator('[data-glossary]');await glossary.focus();await expect(glossary.getByRole('tooltip')).toBeVisible();await glossary.press('Escape');await expect(glossary.getByRole('tooltip')).toBeHidden();
 const long=article.locator('.wiki-code-group').nth(1);await long.getByRole('button',{name:'Show more',exact:true}).click();await expect(long.locator('.wiki-code-file')).not.toHaveClass(/wiki-code-collapsed/);
 await group.getByRole('button',{name:'Wrap lines',exact:true}).first().click();await expect(group.locator('.wiki-code-file').first()).toHaveClass(/wiki-code-wrap/);
 const download=page.waitForEvent('download');await group.getByRole('button',{name:'Download',exact:true}).first().click();expect((await download).suggestedFilename()).toBe('main.js');
 await expect(article.locator('[data-countdown]')).toContainText('Finished');
 const point=article.locator('.wiki-hotspots [data-hotspot-x] button');await point.click();await expect(article.locator('.wiki-hotspot-tip')).toBeVisible();
 await page.locator('#themeToggle').click();await expect(page.locator('body')).toHaveClass(/light/);await expect(article.locator('.wiki-tabs-nav')).toHaveCount(1);
 await page.locator('#languageButton').click();await page.locator('#languageMenu [data-lang=es]').click();
 await expect(article.locator('.wiki-tabs-nav')).toHaveCount(1);await expect(group.locator('.wiki-code-tabs')).toHaveCount(1);
 await expect(article.locator('.wiki-diagram-surface svg').first()).toBeVisible();
 await expect(variable).toHaveValue('wiki.test');await expect(task).toBeChecked();
});
test('ordinary public text does not download optional content libraries',async({page})=>{
 const loaded=[];page.on('request',request=>loaded.push(new URL(request.url()).pathname));
 await open(page,1440,'light');
 loaded.length=0;
 const doc={id:1,slug:'content',titles:{en:'Text only'},content:{en:'<h1>Text only</h1><p>Simple content.</p>'}};
 await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages:[doc],page:doc,categories:[],reactions:[]}}));
 await page.reload();await expect(page.locator('#article h1')).toContainText('Text only');
 await expect(page.locator('#article h1 .wiki-section-link')).toBeAttached();
 expect(loaded.some(url=>/\/vendor\/(?:prism\/|wiki\/(?:math|diagram)\.min(?:-[a-f0-9]+)?\.js)/.test(url))).toBe(false);
});
