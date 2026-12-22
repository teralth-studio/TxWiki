const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import { registerEditorRuntime } from './helpers/editor-runtime.js';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { sanitizePagePreview } from './helpers/page-policy.js';
import { chooseComponent, editablePage, waitForClassicEditor } from './helpers/classic-editor';
import { openPagePreview } from './helpers/editor-tools';
let server, origin;
const avatar = '/media/abcdefghijklmnop.webp';
test.beforeAll(async () => {
  const app = express(); registerEditorRuntime(app); app.use('/languages',express.static(path.join(process.cwd(),'languages'))); app.use(publicScripts, publicStaticOnly);
  app.get(/^\/.*$/, sendPublicHtml('index.html'));
  server = await new Promise(resolve => { const listener = app.listen(0,'127.0.0.1',()=>resolve(listener)); }); origin = 'http://127.0.0.1:'+server.address().port;
});
test.afterAll(async () => {
  if (!server) return;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
});
test.beforeEach(async({page})=>{
  await page.addInitScript(() => {
    document.cookie = 'teralth_cookie_consent=accepted; path=/';
    localStorage.setItem('txwiki.admin.lang', 'en');
  });
  await page.route('**/media/abcdefghijklmnop.webp',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=','base64')}));
  const pages = [{id:1,slug:'home',page_type:'content',titles:{en:'Home'},content:{en:'<h1>Home</h1><h2>Install</h2><h3>Configure</h3><h4>Details</h4><p>Public documentation.</p>'},tags:['Guide'],updated_at:'2026-11-27T12:00:00Z',updated_by_name:'Editor',updated_by_avatar:avatar}];
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),endpoint=url.pathname; let data;
    if(endpoint==='/api/admin/editor/capabilities') return route.continue();
    if(endpoint==='/api/auth/me') data={user:{id:1,username:'Admin',role:'administrator',isPrimaryAdmin:true,avatar},csrfToken:'test'};
    else if(endpoint==='/api/admin/settings/wip')data={languages:['en','es'],wipContent:{en:'<h1>Under maintenance</h1>'}};
    else if(endpoint==='/api/admin/pages/preview')data={html:sanitizePagePreview(request.postDataJSON().html)};
    else if(endpoint==='/api/config')data={site:{name:'Teralth Wiki',supportUrl:'https://support.example.test/',wipContent:{en:'<h1>Under maintenance</h1>'}},spaces:[{slug:'main',name:'Documentation'}],languages:['en','es'],captcha:{enabled:false},headerLinks:[{url:'https://example.test',titles:{en:'Website'},external:true}]};
    else if(endpoint==='/api/pages'){
      if(url.searchParams.get('view')==='navigation') data={pages:pages.filter(p=>p.publication_status!=='draft').map(({id,slug,titles})=>({id,slug,titles})),categories:[],homePageSlug:'home'};
      else {
        const slug=url.searchParams.get('slug')||'home';
        data={homePageSlug:'home',page:pages.find(p=>p.slug===slug&&p.publication_status!=='draft')||null,reactions:[]};
      }
    }
    else if(endpoint==='/api/admin/pages')data={pages,categories:[],homePageSlug:'home'};
    else if(endpoint.startsWith('/api/admin/pages/')&&request.method()==='PUT'){const value=request.postDataJSON(),slug=endpoint.split('/').at(-1),p={id:pages.length+1,slug,titles:value.titles,content:value.content,tags:value.tags,is_wip:value.isWip?1:0,page_type:value.pageType,publication_status:value.publicationStatus};const index=pages.findIndex(p=>p.slug===slug);if(index>=0)pages[index]={...p,id:pages[index].id};else pages.push(p);data={ok:true,slug,space:'main'};}
    else if(endpoint.startsWith('/api/pages/')||endpoint.startsWith('/api/admin/pages/')){const p=pages.find(p=>p.slug===endpoint.split('/').at(-1));data={page:p,reactions:[]};}
    else if(endpoint==='/api/search'){const q=url.searchParams.get('q')||'',tag=url.searchParams.get('tag')||'';data={tags:['Guide','API'],results:pages.filter(p=>p.publication_status!=='draft'&&(!tag||p.tags.includes(tag))&&JSON.stringify(p).toLowerCase().includes(q.toLowerCase())).map(p=>({slug:p.slug,title:p.titles.en,excerpt:'Public documentation.'}))};}
    else if(endpoint==='/api/admin/dashboard')data={version:'1.6.5',timeZone:'UTC',updatePermission:false,visibility:'public',url:origin,health:{},recent:[],attention:{},totals:{users:1,visitors:2,pages:1,reactions:0,happy:0,neutral:0,sad:0},series:[]};
    else data={ok:true};
    await route.fulfill({json:data});
  });
});
for(const width of [390,768,1440])for(const theme of ['light','dark']){
  test(`public navigation, tags and modal search work at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => localStorage.setItem('txwiki.theme', theme), theme);
    await page.goto(origin);
    await expect(page.getByRole('article')).toBeVisible();
    await expect(page.getByRole('button', { name: /Account menu:/ }).locator('img')).toHaveAttribute('src', avatar);
    await page.keyboard.press('Control+k');
    const popup = page.getByRole('dialog'), field = popup.getByRole('combobox');
    await expect(field).toBeFocused();
    await field.fill('Home');
    await expect(popup.getByRole('option')).toHaveCount(1);
    await popup.getByRole('button', { name: 'API', exact: true }).click();
    await expect(popup.getByRole('option')).toHaveCount(0);
    await popup.getByRole('button', { name: 'API', exact: true }).click();
    await expect(popup.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    if (width < 1280) await page.locator('article summary').first().click();
    const outline = width < 1280 ? page.getByRole('article') : page.getByTestId('wiki-outline-scroll');
    await outline.getByRole('button', { name: /Guide/ }).click();
    await expect(popup.getByRole('button', { name: 'Guide', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 });
}
test('editor saves tags, drafts and WIP and can publish a saved draft', async ({ page }) => {
  const list = origin + '/admin/pages?space=main';
  await page.goto(list);
  await page.getByRole('link', { name: 'Create page', exact: true }).click();
  const editor = editablePage(page);
  const tags = page.getByRole('textbox', { name: 'Tags', exact: true });
  const wip = page.getByRole('switch', { name: 'WIP (shows a maintenance notice)', exact: true });
  await expect(editor).toBeVisible();
  await page.getByRole('textbox', { name: 'Title *', exact: true }).fill('Draft article');
  await tags.fill('Guide');
  await tags.press('Enter');
  const settings = page.locator('.admin-section').filter({ has: tags });
  await expect(settings.getByText('Guide', { exact: true })).toBeVisible();
  await tags.fill('Remove me');
  await page.getByRole('button', { name: 'Add tag', exact: true }).click();
  await settings.getByText('Remove me', { exact: true }).getByRole('button', { name: 'Remove tag' }).click();
  await expect(settings.getByText('Remove me', { exact: true })).toHaveCount(0);
  await wip.check();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(list);
  const row = page.getByRole('row', { name: /Draft article/ });
  await expect(row.getByText('Draft', { exact: true })).toBeVisible();
  await expect(row.getByText('WIP', { exact: true })).toBeVisible();
  await expect(row).not.toContainText('draft-article');
  await row.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(wip).toBeChecked();
  await expect(settings.getByText('Guide', { exact: true })).toBeVisible();
  await editor.click();
  await page.keyboard.insertText('Now published');
  await expect(editor).toContainText('Now published');
  const saved = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/admin/pages/draft-article'));
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publish', exact: true }).click();
  expect((await saved).postDataJSON().content.en).toContain('Now published');
  await expect(page.getByText('Changes saved', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(row.getByText('Draft', { exact: true })).toHaveCount(0);
  await expect(row.getByText('WIP', { exact: true })).toBeVisible();
  await row.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(editor).toContainText('Now published');
  await page.getByRole('combobox', { name: 'Page type', exact: true }).selectOption({ label: 'Redirect' });
  await expect(wip).toBeHidden();
  await expect(tags).toBeHidden();
});
test('Overview groups metrics and the workspace selector appears only in page and category lists', async ({ page }) => {
  const paths = [];
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  await page.goto(origin + '/admin/dashboard');
  await expect(page).toHaveURL(origin + '/admin');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Get support', exact: true })).toHaveAttribute('href', 'https://support.example.test/');
  const metrics = page.locator('.admin-metrics').getByRole('article');
  await expect(metrics).toHaveCount(3);
  await expect(metrics.filter({ hasText: 'Registered users' })).toContainText('1');
  expect(paths).not.toContain('/api/admin/pages');
  const space = page.getByRole('combobox', { name: 'Space', exact: true });
  await expect(space).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Pages', exact: true }).click();
  await expect(page).toHaveURL(origin + '/admin/pages?space=main');
  await expect(space).toHaveValue('main');
  await expect(space.getByRole('option', { name: 'Documentation', exact: true })).toHaveCount(1);
});
test('maintenance content supports the full editor and separate languages in WIP settings',async({page})=>{
  await page.goto(origin+'/admin/wip');
  const editor = editablePage(page);
  const language = page.getByRole('combobox', { name: 'Language', exact: true });
  await expect(language).toHaveValue('en');
  const bold = page.locator('.admin-classic-toolbar').getByRole('button', { name: /^Bold/ });
  await expect(bold).toBeVisible();
  await editor.fill('Maintenance in English');
  await editor.press('Home');
  await editor.press('Shift+End');
  await bold.click();
  await expect(editor.locator('strong')).toHaveText('Maintenance in English');
  await editor.press('End');
  await chooseComponent(page, 'Callouts and helpers', 'Hint');
  const note = editor.locator('[data-editor-block="Aviso"]');
  await note.getByRole('textbox', {name:'Content',exact:true}).fill('Scheduled for tonight');
  await language.selectOption('es');
  await editor.fill('Mantenimiento en español');
  const saved = page.waitForRequest(request => request.url().endsWith('/api/admin/settings') && request.method() === 'PUT');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publish', exact: true }).click();
  const body = (await saved).postDataJSON();
  expect(body.wipContent.en).toContain('<strong>Maintenance in English</strong>');
  expect(body.wipContent.en).toContain('data-tx-block');
  expect(body.wipContent.en).toContain('Scheduled for tonight');
  expect(await page.evaluate(html => new DOMParser().parseFromString(html, 'text/html').body.textContent, body.wipContent.es)).toContain('Mantenimiento en español');
});
test('a custom navigation page exposes the full editor and saves components', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() => localStorage.setItem('txwiki.theme', 'dark'));
  await page.route('**/api/admin/header-links', route => route.fulfill({
    json: route.request().method() === 'POST' ? { ok: true } : { links: [] },
  }));
  await page.goto(origin + '/admin/header-links');
  await page.getByRole('button', { name: 'Add link', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Project status');
  const type = page.getByRole('combobox', { name: 'Type', exact: true });
  await type.selectOption({ label: 'Page' });
  const editor = await waitForClassicEditor(page);
  const bold = page.locator('.admin-classic-toolbar').getByRole('button', { name: /^Bold/ });
  if (!(await bold.isVisible())) {
    await page.getByRole('button', { name: 'Reveal or hide additional toolbar items' }).click();
  }
  await expect(bold).toBeVisible();
  await editor.fill('All services online');
  await editor.press('Home');
  await editor.press('Shift+End');
  await bold.click();
  await expect(editor.locator('strong')).toHaveText('All services online');
  await editor.press('End');
  await chooseComponent(page, 'Callouts and helpers', 'Hint');
  const note = editor.locator('[data-editor-block="Aviso"]');
  await note.getByRole('textbox',{name:'Content',exact:true}).fill('Next update on Friday');
  const preview = await openPagePreview(page);
  await expect(preview.getByText('Next update on Friday')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  const saved = page.waitForRequest(request => request.url().endsWith('/api/admin/header-links') && request.method() === 'POST');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  const content = (await saved).postDataJSON().content.en;
  expect(content).toContain('<strong>All services online</strong>');
  expect(content).toContain('data-tx-block');
  expect(content).toContain('Next update on Friday');
  await expect(page.getByText('Changes saved', { exact: true })).toBeVisible();
});
test('WIP articles display maintenance content and hide article reactions',async({page})=>{
  await page.route(/\/api\/pages\?view=page$/,route=>route.fulfill({json:{homePageSlug:'home',page:{id:1,slug:'home',titles:{en:'Home'},content:{en:'<h1>Under maintenance</h1>'},is_wip:1,tags:[]},reactions:[]}}));
  await page.goto(origin);await expect(page.getByRole('article').getByRole('heading', { name: 'Under maintenance' })).toBeVisible();await expect(page.getByRole('region', { name: 'Was this page helpful?' })).toHaveCount(0);
});
test('tags remain available on an article without headings or editing metadata',async({page})=>{
  await page.route(/\/api\/pages\?view=page$/,route=>route.fulfill({json:{homePageSlug:'home',page:{id:1,slug:'home',titles:{en:'Home'},content:{en:'<p>A plain article.</p>'},tags:['Guide']},reactions:[]}}));
  await page.goto(origin);await expect(page.getByTestId('wiki-outline-scroll').getByRole('button', { name: /Guide/ })).toBeVisible();
});
test('search controls follow the selected interface language',async({page})=>{await page.addInitScript(()=>localStorage.setItem('txwiki.lang','es'));await page.goto(origin);await expect(page.getByRole('article')).toBeVisible();await page.keyboard.press('Control+k');await expect(page.getByRole('dialog',{name:'Buscar en la documentación'})).toBeVisible();await page.getByRole('dialog').getByRole('combobox').press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);});
test('empty search does not select an article that is not displayed',async({page})=>{
  await page.goto(origin);await expect(page.getByRole('article')).toBeVisible();await page.keyboard.press('Control+k');await expect(page.getByRole('dialog')).toContainText(/type to search|search by title/i);await page.getByRole('dialog').getByRole('combobox').press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await expect(page).toHaveURL(origin+'/');
});

test('Enter waits for the current search response before opening its result',async({page})=>{
  await page.goto(origin);await expect(page.getByRole('article')).toBeVisible();await page.keyboard.press('Control+k');
  let release;
  await page.route('**/api/search?**', async route => {
    if (new URL(route.request().url()).searchParams.get('q') !== 'Home' || route.request().headers()['x-txwiki-search-commit']) {
      return route.fulfill({ json: { tags: [], results: [] } });
    }
    await new Promise(resolve => { release = resolve; });
    await route.fulfill({ json: { tags: [], results: [{ slug: 'home', title: 'Home', excerpt: 'Documentation.' }] } });
  });
  await page.getByRole('dialog').getByRole('combobox').fill('Home');await page.getByRole('dialog').getByRole('combobox').press('Enter');
  try{await expect.poll(()=>typeof release).toBe('function');await expect(page.getByRole('dialog')).toBeVisible();}
  finally{release?.();}
  await expect(page.getByRole('dialog')).toBeHidden();await expect(page).toHaveURL(/\/home$/);
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`updated editor pairs fields and previews content at ${width}px in ${theme}`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(theme => localStorage.setItem('txwiki.theme',theme), theme);
    await page.goto(origin+'/admin/pages');
    await page.getByRole('link', { name: 'Create page', exact: true }).click();
    const editor = await waitForClassicEditor(page);
    const panel = page.getByRole('heading', { name: 'Page settings', exact: true });
    await expect(panel).toBeVisible();
    const locale = page.getByRole('combobox', { name: 'Language', exact: true });
    const titleField = page.getByRole('textbox', { name: 'Title *', exact: true });
    await expect(locale).toHaveValue('en');
    await expect(locale.locator('option:checked')).toHaveText('English');
    const language = await locale.boundingBox();
    const title = await titleField.boundingBox();
    if(width>600){expect(Math.abs(language.y-title.y)).toBeLessThan(2);expect(title.x).toBeGreaterThan(language.x);}else{expect(title.y).toBeGreaterThanOrEqual(language.y);}
    await titleField.fill('Editor preview');
    await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
    const icon = page.getByRole('textbox', { name: 'Icon', exact: true });
    await icon.fill('fa-solid fa-book-open');
    await expect(icon).toHaveValue('fa-solid fa-book-open');
    await icon.clear();
    await expect(icon).toHaveValue('');
    await page.getByRole('textbox', { name: 'Tags', exact: true }).fill('Preview tag');
    await page.getByRole('button', { name: 'Add tag', exact: true }).click();
    await expect(page.getByText('Preview tag', { exact: true })).toBeVisible();
    await editor.fill('Previewed content');
    await expect(editor).toContainText('Previewed content');
    await expect(page.locator('.wiki-editor-preview')).toHaveCount(0);
    const preview = await openPagePreview(page);
    await expect(preview).toContainText('Previewed content');
    await page.keyboard.press('Escape');
    await expect(preview).toBeHidden();

    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    await panel.scrollIntoViewIfNeeded();
    await page.screenshot({path:test.info().outputPath(`txwiki-update9-${width}-${theme}.png`),fullPage:true});
  });
}

test('header link editor retains translated titles and supports optional icons', async ({page}) => {
  let saved;
  const id = '11111111-1111-1111-1111-111111111111';
  await page.route('**/api/admin/header-links', route => {
    if (route.request().method() === 'GET') return route.fulfill({json:{links:saved ? [{id,...saved}] : []}});
    saved=route.request().postDataJSON();
    return route.fulfill({json:{links:[{id,...saved}]}});
  });
  await page.route('**/api/admin/header-links/' + id, route => {
    expect(route.request().method()).toBe('PUT');
    saved=route.request().postDataJSON();
    return route.fulfill({json:{links:[{id,...saved}]}});
  });
  await page.goto(origin+'/admin/header-links');
  const add=page.getByRole('button',{name:'Add link',exact:true});
  const title=page.getByRole('textbox',{name:'Title',exact:true});
  const locale=page.getByRole('combobox',{name:'Language',exact:true});
  const icon=page.getByRole('textbox',{name:'Icon',exact:true});
  const save=page.getByRole('button',{name:'Save changes',exact:true});
  await add.click();
  await expect(add).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await title.fill('Discard this');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(add).toBeVisible();
  expect(saved).toBeUndefined();

  await add.click();
  await expect(icon).not.toHaveAttribute('required');
  await expect(title).toHaveValue('');
  await title.fill('Help');
  await locale.selectOption('es');
  await title.fill('Ayuda');
  await locale.selectOption('en');
  await expect(title).toHaveValue('Help');
  await icon.fill('fa-solid fa-link');
  await page.getByRole('combobox',{name:'Type',exact:true}).selectOption('Enlace externo');
  await page.getByRole('textbox',{name:/^Destination/}).fill('https://example.test/help');
  await save.click();
  await expect(add).toBeVisible();
  expect(saved.titles).toEqual({en:'Help',es:'Ayuda'});
  expect(saved.icon).toBe('fa-solid fa-link');

  await page.getByRole('button',{name:'Edit',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await title.fill('Help center');
  await save.click();
  await expect(add).toBeVisible();
  expect(saved.titles).toEqual({en:'Help center',es:'Ayuda'});
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces:[{slug:'main',name:'Documentation'}],languages:['en'],headerLinks:[{url:'https://example.test/help',titles:{en:'Help'},icon:saved.icon,external:true}]}}));
  await page.goto(origin);
  const link=page.getByRole('navigation',{name:'Site links'}).getByRole('link',{name:/Help/});
  await expect(link).toContainText('Help');
  await expect(link.locator('svg.lucide-link')).toBeVisible();
  await expect.poll(()=>link.evaluate(node=>{
    const icon=node.querySelector('svg.lucide-link');
    const text=[...node.childNodes].find(child=>child.nodeType===Node.TEXT_NODE&&child.textContent.trim());
    if(!icon||!text)return 0;
    const range=document.createRange();range.selectNodeContents(text);
    return range.getBoundingClientRect().left-icon.getBoundingClientRect().right;
  })).toBeGreaterThanOrEqual(5.5);
});

test('Navigation creates a content page with translated bodies', async ({page}) => {
  let saved;
  const id='11111111-1111-1111-1111-111111111111';
  await page.route('**/api/admin/header-links', route => {
    if(route.request().method()!=='GET')saved=route.request().postDataJSON();
    return route.fulfill({json:{links:saved ? [{ ...saved, id, url:'/navigation/'+id }] : []}});
  });
  await page.goto(origin+'/admin/header-links');
  const add=page.getByRole('button',{name:'Add link',exact:true});
  await add.click();
  const title=page.getByRole('textbox',{name:'Title',exact:true});
  await title.fill('About');
  await page.getByRole('combobox',{name:'Type',exact:true}).selectOption('Página');
  const body=await waitForClassicEditor(page);
  await body.fill('About the company');
  await page.getByRole('combobox',{name:'Language',exact:true}).selectOption('es');
  await title.fill('Acerca de');
  await body.fill('Sobre la empresa');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect(add).toBeVisible();
  await expect(page.getByRole('main')).toContainText('About');
  expect(saved.type).toBe('page');
  expect(saved.content.en).toContain('About the company');
  expect(saved.content.es).toContain('Sobre la empresa');
  await expect(body).toHaveCount(0);
});
test('installed updates paginate five at a time and keep the current version', async ({page})=>{
  await page.route('**/api/admin/updates*', route => {
    const url=new URL(route.request().url());
    if(url.pathname.endsWith('/latest'))return route.fulfill({json:{available:false,latestVersion:'1.7.8'}});
    const current=Number(url.searchParams.get('page')||1);
    return route.fulfill({json:{configured:true,currentVersion:'1.7.8',page:current,totalPages:3,updates:Array.from({length:current===3?2:5},(_,i)=>({release_version:`1.7.${13-(current-1)*5-i}`,update_id:`update-${(current-1)*5+i}`,applied_at:'2026-11-27T12:00:00Z'}))}});
  });
  await page.goto(origin+'/admin/updates');
  const history = page.locator('.admin-section').filter({ has: page.getByRole('heading', { name: 'Update history', exact: true }) });
  const rows = history.getByRole('table').locator('tbody').getByRole('row');
  const next = history.getByRole('button', { name: 'Next', exact: true });
  await expect(rows).toHaveCount(5);
  await next.click();
  await expect(rows.first()).toContainText('1.7.8');
  await next.click();
  await expect(rows).toHaveCount(2);
  await expect(next).toBeDisabled();
  await expect(page.getByText('Installed version 1.7.8', { exact: true })).toBeVisible();
  await expect(page.getByRole('main').locator('input[type="file"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Check for updates', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Your system is up to date.');
});

test('the space form keeps localized names and validates shared slugs', async ({page}) => {
  const spaces=[{slug:'main',name:'Documentation',titles:{en:'Documentation'},icon:'fa-solid fa-book-open'}];
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces,languages:['en','es'],languageCatalog:[],captcha:{enabled:false},headerLinks:[]}}));
  let saved;
  await page.route('**/api/admin/spaces',route=>{
    saved=route.request().postDataJSON();
    spaces.push({...saved,name:saved.titles.en});
    return route.fulfill({json:{ok:true}});
  });
  await page.goto(origin+'/admin/spaces');
  await page.getByRole('button',{name:'Add space',exact:true}).click();
  const title = page.getByRole('textbox', { name: 'Title', exact: true });
  const slug = page.getByRole('textbox', { name: /^Slug/ });
  const save = page.getByRole('button', { name: 'Save changes', exact: true });
  await title.fill('API guide');
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('es');
  await title.fill('Guía API');
  await slug.fill('bad/route');
  await save.click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(saved).toBeUndefined();
  await slug.fill('api-guide');
  await page.getByRole('combobox', { name: 'Branding type', exact: true }).selectOption({ label: 'Font Awesome icon' });
  await page.getByRole('textbox', { name: 'Icon', exact: true }).fill('fa-solid fa-book');
  await expect(title).toHaveValue('Guía API');
  await expect(slug).toHaveValue('api-guide');
  await save.click();
  await expect(page.getByRole('table').locator('tbody').getByRole('row')).toHaveCount(2);
  expect(saved.titles).toEqual({en:'API guide',es:'Guía API'});
  expect(saved.icon).toBe('fa-solid fa-book');
  await page.goto(origin);
  const picker=page.getByRole('button',{name:/Switch space:/});
  await expect(picker).toBeVisible();
  await picker.click();
  const spaceMenu = page.getByRole('menu');
  await expect(spaceMenu.getByRole('menuitem', { name: /API guide/ })).toHaveAttribute('href','/api-guide');
  await expect(spaceMenu.getByRole('menuitem', { name: /Browse spaces|Explore spaces/i })).toHaveAttribute('href','/spaces');
  await expect(page.getByRole('menu').locator('small')).toHaveCount(0);
  await expect.poll(()=>spaceMenu.evaluate(element=>{
    const menu = element.getBoundingClientRect();
    const trigger = document.querySelector('[data-testid="wiki-navigation-scroll"] button[aria-haspopup="menu"]')?.getBoundingClientRect();
    if (!trigger) return Infinity;
    return Math.abs(element.dataset.side === 'top' ? trigger.top - menu.bottom : menu.top - trigger.bottom);
  })).toBeLessThan(12);
});

test('SMTP message editor saves and returns to the list', async ({ page }) => {
  let message = { id: 'register', subject: 'Confirm your account', html: '<p>Hello {{username}}</p>' };
  await page.route('**/api/admin/smtp', route => route.fulfill({ json: { smtp: { enabled: false } } }));
  await page.route('**/api/admin/smtp/messages', route => route.fulfill({ json: { messages: [message] } }));
  await page.route('**/api/admin/smtp/messages/register', async route => {
    if (route.request().method() === 'PUT') {
      message = { ...message, ...route.request().postDataJSON() };
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { ...message, variables: [{ name: 'username', description: 'Username' }] } });
  });
  await page.goto(origin + '/admin/smtp');
  const edit = page.getByRole('button', { name: 'Edit', exact: true });
  await edit.click();
  const template = page.getByRole('dialog', { name: 'Email template' });
  await expect(template).toBeVisible();
  await expect(template.getByText('Allowed variables: {{username}}', { exact: true })).toBeVisible();
  await template.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(edit).toBeVisible();
  await edit.click();
  await template.getByLabel('Subject').fill('Confirm your email');
  await template.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(template).toHaveCount(0);
  await expect(page.getByText('Confirm your email', { exact: true })).toBeVisible();
  expect(message.subject).toBe('Confirm your email');
});

test('SMTP can be disabled without configuration and backup retention accepts zero',async({page})=>{
  let smtpSaved, backupSaved;
  await page.route('**/api/admin/smtp',route=>{
    if(route.request().method()==='PUT')smtpSaved=route.request().postDataJSON();
    return route.fulfill({json:{smtp:{enabled:smtpSaved?.enabled!==false,host:'smtp.example.test',port:587,user:'sender',from:'wiki@example.test',secure:false}}});
  });
  await page.route('**/api/admin/smtp/messages', route => route.fulfill({ json: { messages: [] } }));
  await page.route('**/api/admin/backups',route=>route.fulfill({json:{backups:[],permissions:{schedule:true},retention:5,cron:'0 2 * * *',timeZone:'UTC'}}));
  await page.route('**/api/admin/backups/schedule',route=>{
    backupSaved=route.request().postDataJSON();return route.fulfill({json:{ok:true}});
  });
  await page.goto(origin+'/admin/smtp');
  await expect(page.getByLabel(/^Server/)).toBeVisible();
  const enabled = page.getByRole('switch', {name:'Enable SMTP'});
  await enabled.click();
  await expect(enabled).not.toBeChecked();
  await expect(page.getByLabel(/^Server/)).toBeHidden();
  const save = page.getByRole('button',{name:'Save changes',exact:true});
  const toggle = await enabled.boundingBox();
  const saveButton = await save.boundingBox();
  expect(saveButton.y).toBeGreaterThanOrEqual(toggle.y + toggle.height);
  expect(Math.abs(saveButton.x - toggle.x)).toBeLessThan(2);
  await save.click();
  await expect.poll(()=>smtpSaved).toEqual({enabled:false});
  await page.goto(origin+'/admin/backups');
  await expect(page.getByRole('combobox',{name:'Time zone'})).toHaveCount(0);
  await page.getByLabel('Retention (days)').fill('0');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect.poll(()=>backupSaved?.retention).toBe(0);
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`Captcha toggles its settings with an aligned save button at ${width}px in ${theme}`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
    let saved;
    await page.route('**/api/admin/captcha',route=>{
      if(route.request().method()==='PUT')saved=route.request().postDataJSON();
      return route.fulfill({json:{captcha:{enabled:false,provider:'recaptcha',variant:'v3',siteKey:'test-site-key',secretConfigured:true,minScore:0.5,...saved}}});
    });
    await page.goto(origin+'/admin/captcha');
    const provider = page.getByRole('combobox',{name:'Provider'});
    const key = page.getByRole('textbox',{name:'Public key'});
    const score = page.getByRole('spinbutton',{name:/Minimum score/});
    const enabled = page.getByRole('switch',{name:'Enable captcha'});
    const save = page.getByRole('button',{name:'Save changes',exact:true});
    await expect(provider).toBeHidden();
    await expect(key).toBeHidden();
    const row=enabled.locator('..');
    await expect(row).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(row).toHaveCSS('border-top-width','0px');
    const switchBox=await row.boundingBox(),button=await save.boundingBox();
    expect(button.y).toBeGreaterThanOrEqual(switchBox.y+switchBox.height);
    expect(Math.abs(button.x-switchBox.x)).toBeLessThan(2);
    await enabled.click();
    await expect(provider).toBeVisible();
    await expect(key).toHaveValue('test-site-key');
    await expect(score).toHaveValue('0.5');
    await score.fill('0.75');
    await provider.selectOption('turnstile');
    await expect(score).toBeHidden();
    await enabled.click();
    await expect(provider).toHaveCount(0);
    await save.click();
    await expect.poll(()=>saved?.enabled).toBe(false);
    expect(saved.siteKey).toBe('test-site-key');
    expect(saved.minScore).toBe(0.75);
    await enabled.click();
    await expect(provider).toHaveValue('turnstile');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
