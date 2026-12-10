const { publicScripts, publicStaticOnly, sendPublicHtml } = require('../scripts/public-scripts');
import { registerEditorRuntime } from './helpers/editor-runtime.js';
import { test, expect } from '@playwright/test';
import express from 'express';
import path from 'node:path';
import { sanitizePagePreview } from './helpers/page-policy.js';
let server, origin;
const avatar = '/media/abcdefghijklmnop.webp';
test.beforeAll(async () => {
  const app = express(); registerEditorRuntime(app); app.use('/languages',express.static(path.join(process.cwd(),'languages'))); app.use(publicScripts, publicStaticOnly);
  app.get(/^\/.*$/, sendPublicHtml('index.html'));
  server = await new Promise(resolve => { const listener = app.listen(0,'127.0.0.1',()=>resolve(listener)); }); origin = 'http://127.0.0.1:'+server.address().port;
});
test.afterAll(async()=>{ if(server) await new Promise(resolve=>server.close(resolve)); });
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{ document.cookie='teralth_cookie_consent=accepted; path=/'; });
  await page.route('**/media/abcdefghijklmnop.webp',route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlS8AAAAASUVORK5CYII=','base64')}));
  const pages = [{id:1,slug:'home',page_type:'content',titles:{en:'Home'},content:{en:'<h1>Home</h1><h2>Install</h2><h3>Configure</h3><h4>Details</h4><p>Public documentation.</p>'},tags:['Guide'],updated_at:'2026-11-27T12:00:00Z',updated_by_name:'Editor',updated_by_avatar:avatar}];
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),endpoint=url.pathname; let data;
    if(endpoint==='/api/auth/me') data={user:{id:1,username:'Admin',role:'administrator',isPrimaryAdmin:true,avatar},csrfToken:'test'};
    else if(endpoint==='/api/admin/pages/preview')data={html:sanitizePagePreview(request.postDataJSON().html)};
    else if(endpoint==='/api/config')data={site:{name:'Teralth Wiki',wipContent:{en:'<h1>Under maintenance</h1>'}},spaces:[{slug:'main',name:'Documentation'}],languages:['en','es'],captcha:{enabled:false},headerLinks:[{url:'https://example.test',titles:{en:'Website'},external:true}]};
    else if(endpoint==='/api/pages'||endpoint==='/api/admin/pages')data={pages:endpoint==='/api/pages'?pages.filter(p=>p.publication_status!=='draft'):pages,categories:[],homePageSlug:'home',page:pages[0],reactions:[]};
    else if(endpoint.startsWith('/api/admin/pages/')&&request.method()==='PUT'){const value=request.postDataJSON(),slug=endpoint.split('/').at(-1),p={id:pages.length+1,slug,titles:value.titles,content:value.content,tags:value.tags,is_wip:value.isWip?1:0,page_type:value.pageType,publication_status:value.publicationStatus};const index=pages.findIndex(p=>p.slug===slug);if(index>=0)pages[index]=p;else pages.push(p);data={ok:true,slug,space:'main'};}
    else if(endpoint.startsWith('/api/pages/')||endpoint.startsWith('/api/admin/pages/')){const p=pages.find(p=>p.slug===endpoint.split('/').at(-1));data={page:p,reactions:[]};}
    else if(endpoint==='/api/search'){const q=url.searchParams.get('q')||'',tag=url.searchParams.get('tag')||'';data={tags:['Guide','API'],results:pages.filter(p=>p.publication_status!=='draft'&&(!tag||p.tags.includes(tag))&&JSON.stringify(p).toLowerCase().includes(q.toLowerCase())).map(p=>({slug:p.slug,title:p.titles.en,excerpt:'Public documentation.'}))};}
    else if(endpoint==='/api/admin/dashboard')data={version:'1.6.5',timeZone:'UTC',updatePermission:false,totals:{users:1,visitors:2,pages:1,reactions:0,happy:0,neutral:0,sad:0},series:[]};
    else data={ok:true};
    await route.fulfill({json:data});
  });
});
for(const width of [390,768,1440])for(const theme of ['light','dark']){
  test(`public navigation, tags and modal search work at ${width}px in ${theme}`,async({page})=>{
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(theme => localStorage.setItem('wiki-theme', theme), theme);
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
test('editor saves tags, drafts and WIP and can publish a saved draft',async({page})=>{
  await page.goto(origin+'/admin/pages');await page.locator('#newPage').click();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();
  await page.locator('#editTitle').fill('Draft article');await page.locator('#editTags').fill('Guide');await page.locator('#editTags').press('Enter');await expect(page.locator('.tag-chip')).toContainText('Guide');
  await page.locator('#editTags').fill('Remove me');await page.locator('#editTags').press('Enter');await page.getByRole('button',{name:'Remove tag: Remove me'}).click();
  await page.locator('#editWip').check();await page.locator('#saveDraft').click();await expect(page.locator('.Toastify__toast')).toContainText('Page saved');await page.goto(origin+'/admin/pages');await expect(page.locator('.draft-badge')).toHaveText('Draft');
  await expect(page.locator('.wip-badge')).toHaveText('WIP');
  const row = page.locator('.page-row[data-slug="draft-article"]');
  await expect(row.locator('.sidebar-version')).toHaveCount(0);
  await expect(row.locator('.page-row-title')).toContainText('Draft article');
  await page.locator('.edit-page[data-slug="draft-article"]').click();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#editWip')).toBeChecked();await expect(page.locator('.tag-chip')).toHaveText('Guide×');await page.locator('#editContent').fill('Now published');await page.locator('#savePage').click();await expect(page.locator('.Toastify__toast')).toContainText('Page saved');await page.goto(origin+'/admin/pages');await expect(page.locator('.draft-badge')).toHaveCount(0);await expect(page.locator('.wip-badge')).toHaveText('WIP');
  await page.locator('.edit-page[data-slug="draft-article"]').click();await expect(page.locator('#savePage')).toBeEnabled();await page.locator('#editPageType').selectOption('redirect');await expect(page.locator('#editWip')).toBeHidden();await expect(page.locator('#editTags')).toBeHidden();
});
test('breadcrumbs omit workspaces outside pages/categories and dashboard icons sit on the right',async({page})=>{
  const paths = [];
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  await page.goto(origin+'/admin/dashboard');
  await expect(page.locator('#adminNavigation .fa-gauge')).toBeVisible();
  await expect(page.getByRole('link',{name:'Join Now'})).toHaveAttribute('href','https://discord.gg/n6uDZTJ7QR');
  expect(paths).not.toContain('/api/admin/pages');
  await expect(page.locator('#breadcrumbs')).toHaveText(/Administration.*Dashboard/);await expect(page.locator('#breadcrumbs')).not.toContainText('Documentation');
  const card=page.locator('.dashboard-metric').first(),icon=await card.locator('.dashboard-metric-icon').boundingBox(),label=await card.locator('.dashboard-metric-label').boundingBox();expect(icon.x).toBeGreaterThan(label.x+label.width);
  await page.goto(origin+'/admin/pages');await expect(page.locator('#breadcrumbs')).toContainText('Documentation');
});
test('maintenance content supports separate languages in WIP settings',async({page})=>{
  await page.goto(origin+'/admin/wip');
  await expect(page.locator('#saveSettings')).toBeEnabled();
  await expect(page.locator('#wipContentEditor')).toHaveAttribute('contenteditable','true');
  await page.locator('#wipContentEditor').fill('Maintenance in English');
  await page.locator('#wipLanguage').selectOption('es');await page.locator('#wipContentEditor').fill('Mantenimiento en español');
  const saved=page.waitForRequest(request=>request.url().endsWith('/api/admin/settings')&&request.method()==='PUT');
  await page.locator('#saveSettings').click();const body=(await saved).postDataJSON();expect(body.wipContent.en).toContain('Maintenance in English');expect(body.wipContent.es).toContain('Mantenimiento en español');
});
test('WIP articles display maintenance content and hide article reactions',async({page})=>{
  await page.route('**/api/pages',route=>route.fulfill({json:{pages:[{id:1,slug:'home',titles:{en:'Home'}}],categories:[],homePageSlug:'home',page:{id:1,slug:'home',titles:{en:'Home'},content:{en:'<h1>Under maintenance</h1>'},is_wip:1,tags:[]},reactions:[]}}));
  await page.goto(origin);await expect(page.getByRole('article').getByRole('heading', { name: 'Under maintenance' })).toBeVisible();await expect(page.getByRole('group', { name: 'Was this page helpful?' })).toHaveCount(0);
});
test('tags remain available on an article without headings or editing metadata',async({page})=>{
  await page.route('**/api/pages',route=>route.fulfill({json:{pages:[{id:1,slug:'home',titles:{en:'Home'}}],categories:[],homePageSlug:'home',page:{id:1,slug:'home',titles:{en:'Home'},content:{en:'<p>A plain article.</p>'},tags:['Guide']},reactions:[]}}));
  await page.goto(origin);await expect(page.getByTestId('wiki-outline-scroll').getByRole('button', { name: /Guide/ })).toBeVisible();
});
test('search controls follow the selected interface language',async({page})=>{await page.addInitScript(()=>localStorage.setItem('wiki-language','es'));await page.goto(origin);await expect(page.getByRole('article')).toBeVisible();await page.keyboard.press('Control+k');await expect(page.getByRole('dialog',{name:'Buscar en la documentación'})).toBeVisible();await page.getByRole('dialog').getByRole('combobox').press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);});
test('empty search does not select an article that is not displayed',async({page})=>{
  await page.goto(origin);await expect(page.getByRole('article')).toBeVisible();await page.keyboard.press('Control+k');await expect(page.getByRole('dialog')).toContainText(/type to search|search by title/i);await page.getByRole('dialog').getByRole('combobox').press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await expect(page).toHaveURL(origin+'/');
});

test('Enter waits for the current search response before opening its result',async({page})=>{
  await page.goto(origin);await expect(page.getByRole('article')).toBeVisible();await page.keyboard.press('Control+k');
  let release;
  await page.route('**/api/search?**',async route=>{if(new URL(route.request().url()).searchParams.get('q')!=='Home')return route.fulfill({json:{tags:[],results:[]}});await new Promise(resolve=>release=resolve);await route.fulfill({json:{tags:[],results:[{slug:'home',title:'Home',excerpt:'Documentation.'}]}});});
  await page.getByRole('dialog').getByRole('combobox').fill('Home');await page.getByRole('dialog').getByRole('combobox').press('Enter');
  try{await expect.poll(()=>typeof release).toBe('function');await expect(page.getByRole('dialog')).toBeVisible();}
  finally{release?.();}
  await expect(page.getByRole('dialog')).toBeHidden();await expect(page).toHaveURL(/\/home$/);
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`updated editor pairs fields and previews content at ${width}px in ${theme}`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(theme => localStorage.setItem('wiki-theme',theme), theme);
    await page.goto(origin+'/admin/pages');
    await page.locator('#newPage').click();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();
    await expect(page.locator('#editLanguage option').first()).toHaveText('English');
    const language = await page.locator('#editLanguage').boundingBox();
    const title = await page.locator('#editTitle').boundingBox();
    if(width>600){expect(Math.abs(language.y-title.y)).toBeLessThan(2);expect(title.x).toBeGreaterThan(language.x);}else{expect(title.y).toBeGreaterThanOrEqual(language.y);}
    await page.locator('#editTitle').fill('Editor preview');
    await expect(page.locator('#editorHeading')).toHaveText('Create new page: Editor preview');
    await page.locator('#editIconFields [data-brand-pick]').click();
    await expect(page.locator('.brand-icon-grid button')).toHaveCount(20);
    await page.locator('[data-icon-name="book-open"]').click();
    await expect(page.locator('dialog.tx-dialog')).toHaveCount(0);
    await expect(page.locator('#editIconIcon')).toHaveValue('fa-solid fa-book-open');
    await page.locator('#editIconMode').selectOption('none');
    await expect(page.locator('#editIconFields [data-brand-disabled]')).toBeDisabled();
    await expect(page.locator('#editIconFields [data-brand-preview]')).toBeHidden();
    await page.locator('#editTags').fill('Preview tag');
    await page.locator('#addPageTag').click();
    await expect(page.locator('.tag-chip')).toContainText('Preview tag');
    await page.locator('#editContent').fill('Previewed content');
    await expect(page.locator('.wiki-editor-preview')).toContainText('Previewed content');

    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if (width === 1440) {
      await expect(page.locator('.wiki-live-reader')).toBeVisible();
    }
    await page.locator('#pageEditorSettingsPanel').scrollIntoViewIfNeeded();
    await page.screenshot({path:test.info().outputPath(`txwiki-update9-${width}-${theme}.png`),fullPage:true});
  });
}

test('header link editor retains translated titles and supports optional icons', async ({page}) => {
  let saved;
  const id = '11111111-1111-1111-1111-111111111111';
  await page.route('**/api/admin/header-links', route => {
    if(route.request().method()==='GET')return route.fulfill({json:{links:saved ? [{id,...saved}] : []}});
    saved=route.request().postDataJSON();
    return route.fulfill({json:{links:[{id:'11111111-1111-1111-1111-111111111111',...saved}]}});
  });
  await page.route('**/api/admin/header-links/' + id, route => {
    expect(route.request().method()).toBe('PUT');
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { links: [{id, ...saved}] } });
  });
  await page.goto(origin+'/admin/header-links');
  await page.getByRole('button',{name:'Add link',exact:true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#headerLinkRows')).toBeHidden();
  await page.locator('#navigationTitle').fill('Discard this');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('#headerLinkRows')).toBeVisible();
  expect(saved).toBeUndefined();
  await page.getByRole('button',{name:'Add link',exact:true}).click();
  await expect(page.locator('#navigationTitle')).toHaveValue('');
  await expect(page.locator('#navigationBrandMode option')).toHaveCount(2);
  await expect(page.locator('#navigationBrandMode')).toHaveValue('none');
  await page.locator('#navigationTitle').fill('Help');
  await page.locator('#navigationLanguage').selectOption('es');
  await page.locator('#navigationTitle').fill('Ayuda');
  await page.locator('#navigationLanguage').selectOption('en');
  await expect(page.locator('#navigationTitle')).toHaveValue('Help');
  await page.locator('#navigationBrandMode').selectOption('icon');
  await page.locator('#navigationBrandFields [data-brand-pick]').click();
  await expect(page.locator('#navigationBrandIconOptions button')).toHaveCount(20);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('[data-icon-name="link"]').click();
  await page.locator('#navigationRoute').fill('https://example.test/help');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#headerLinkRows')).toContainText('Help');
  expect(saved.titles).toEqual({en:'Help',es:'Ayuda'});
  expect(saved.icon).toBe('fa-solid fa-link');
  await page.getByRole('button', { name: 'Edit Help' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('#navigationTitle').fill('Help center');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#headerLinkRows')).toContainText('Help center');
  expect(saved.titles).toEqual({en:'Help center',es:'Ayuda'});
await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces:[{slug:'main',name:'Documentation'}],languages:['en'],headerLinks:[{url:'https://example.test/help',titles:{en:'Help'},icon:'fa-solid fa-link',external:true}]}}));await page.goto(origin);const headerLink=page.getByRole('navigation',{name:'Site links'}).getByRole('link',{name:/Help/});await expect(headerLink).toContainText('Help');await expect(headerLink.locator('svg').first()).toBeVisible();await expect.poll(()=>headerLink.evaluate(node=>{
  const icon=node.querySelector('svg');
  const text=[...node.childNodes].find(child=>child.nodeType===Node.TEXT_NODE&&child.textContent.trim());
  const range=document.createRange();range.selectNodeContents(text);
  return range.getBoundingClientRect().left-icon.getBoundingClientRect().right;
})).toBeGreaterThanOrEqual(5.5);});

test('Navigation creates a content page with translated bodies', async ({page}) => {
  let saved;
  await page.route('**/api/admin/header-links', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { links: [] } });
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { links: [{
      id: '11111111-1111-1111-1111-111111111111',
      url: '/navigation/11111111-1111-1111-1111-111111111111',
      ...saved,
    }] } });
  });
  await page.goto(origin + '/admin/header-links');
  await page.getByRole('button', { name: 'Add link', exact: true }).click();
  await page.locator('#navigationTitle').fill('About');
  await page.locator('#navigationType').selectOption('page');
  await expect(page.locator('#navigationContentPane')).toHaveAttribute('aria-busy', 'false');
  const body = page.locator('#navigationContent[contenteditable=true]');
  await body.fill('About the company');
  await page.locator('#navigationLanguage').selectOption('es');
  await page.locator('#navigationTitle').fill('Acerca de');
  await body.fill('Sobre la empresa');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#headerLinkRows')).toContainText('About');
  expect(saved.type).toBe('page');
  expect(saved.content.en).toContain('About the company');
  expect(saved.content.es).toContain('Sobre la empresa');
  await expect.poll(() => page.evaluate(() => Boolean(window.tinymce?.get('navigationContent')))).toBe(false);
});

test('installed updates paginate five at a time and keep the current version', async ({page})=>{
  await page.route('**/api/admin/updates*', route => {
    const url=new URL(route.request().url());
    if(url.pathname.endsWith('/latest'))return route.fulfill({json:{available:false,latestVersion:'1.7.8'}});
    const current=Number(url.searchParams.get('page')||1);
    return route.fulfill({json:{configured:true,currentVersion:'1.7.8',page:current,totalPages:3,updates:Array.from({length:current===3?2:5},(_,i)=>({release_version:`1.7.${13-(current-1)*5-i}`,update_id:`update-${(current-1)*5+i}`,applied_at:'2026-11-27T12:00:00Z'}))}});
  });
  await page.goto(origin+'/admin/updates');
  await expect(page.locator('.update-history-row')).toHaveCount(5);
  await page.locator('.update-history-pagination').getByRole('button',{name:'Next',exact:true}).click();
  await expect(page.locator('.update-history-row').first()).toContainText('1.7.8');
  await page.locator('.update-history-pagination').getByRole('button',{name:'Page 3',exact:true}).click();
  await expect(page.locator('.update-history-row')).toHaveCount(2);
  await expect(page.locator('#updateVersionBadge')).toContainText('1.7.8');
  await expect(page.locator('.update-install-section')).not.toContainText('The ZIP SSH key must match');
});

test('space dialogs keep localized names and validate shared slugs', async ({page}) => {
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
  await page.locator('#navigationTitle').fill('API guide');
  await page.locator('#navigationLanguage').selectOption('es');
  await page.locator('#navigationTitle').fill('Guía API');
  await page.locator('#navigationRoute').fill('api guide');
  await expect(page.locator('#navigationRoute')).toHaveValue('api-guide');
  await page.locator('#navigationRoute').fill('bad/route');
  await page.locator('.admin-inline-editor button[type=submit]').click();
  expect(saved).toBeUndefined();
  await page.locator('#navigationRoute').fill('api-guide');
  await page.locator('#navigationBrandMode').selectOption('icon');
  await page.locator('#navigationBrandFields [data-brand-pick]').click();
  await expect(page.getByRole('heading',{name:'Choose icon',exact:true})).toBeVisible();
  await page.locator('.dialog-cancel').click();
  await expect(page.locator('#navigationTitle')).toHaveValue('Guía API');
  await expect(page.locator('#navigationRoute')).toHaveValue('api-guide');
  await page.locator('#navigationBrandFields [data-brand-pick]').click();
  await page.locator('[data-icon-name="book"]').click();
  await expect(page.getByRole('heading',{name:'Add space',exact:true})).toBeVisible();
  await page.locator('.admin-inline-editor button[type=submit]').click();
  await expect(page.locator('#spaceRows .navigation-row')).toHaveCount(2);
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

test('SMTP message editor saves inline and returns to the list', async ({ page }) => {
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
  await expect(page.getByRole('heading', { name: 'Edit email message' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(edit).toBeVisible();
  await edit.click();
  await page.getByLabel('Email subject').fill('Confirm your email');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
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
  await expect(page.locator('#smtpHost')).toBeVisible();
  await page.locator('#smtpEnabled').uncheck();
  await expect(page.locator('#smtpHost')).toBeHidden();
  const toggle = await page.locator('.smtp-settings > .admin-switch-row').boundingBox();
  const saveButton = await page.locator('#saveSmtp').boundingBox();
  expect(saveButton.y).toBeGreaterThanOrEqual(toggle.y + toggle.height);
  expect(Math.abs(saveButton.x - toggle.x)).toBeLessThan(2);
  await page.locator('#saveSmtp').click();
  await expect.poll(()=>smtpSaved).toEqual({enabled:false});
  await page.goto(origin+'/admin/backups');
  await expect(page.locator('#backupTimeZone')).toHaveCount(0);
  await page.locator('#backupRetention').fill('0');
  await page.getByRole('button',{name:'Save schedule',exact:true}).click();
  await expect.poll(()=>backupSaved?.retention).toBe(0);
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`Captcha toggles its settings with an aligned save button at ${width}px in ${theme}`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
    let saved;
    await page.route('**/api/admin/captcha',route=>{
      if(route.request().method()==='PUT')saved=route.request().postDataJSON();
      return route.fulfill({json:{captcha:{enabled:false,provider:'recaptcha',variant:'v3',siteKey:'test-site-key',secretConfigured:true,minScore:0.5,...saved}}});
    });
    await page.goto(origin+'/admin/captcha');
    await expect(page.locator('#captchaProvider')).toBeHidden();
    await expect(page.locator('#captchaSiteKey')).toBeHidden();
    const row=page.locator('.captcha-settings > .admin-switch-row');
    await expect(row).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(row).toHaveCSS('border-top-width','0px');
    const switchBox=await row.boundingBox(),button=await page.locator('#saveCaptcha').boundingBox();
    expect(button.y).toBeGreaterThanOrEqual(switchBox.y+switchBox.height);
    expect(Math.abs(button.x-switchBox.x)).toBeLessThan(2);
    await page.locator('#captchaEnabled').check();
    await expect(page.locator('#captchaProvider')).toBeVisible();
    await expect(page.locator('#captchaSiteKey')).toHaveValue('test-site-key');
    await expect(page.locator('#captchaScore')).toBeVisible();
    await page.locator('#captchaProvider').selectOption('turnstile');
    await expect(page.locator('#captchaScore')).toBeHidden();
    await page.locator('#captchaEnabled').uncheck();
    await expect(page.locator('.captcha-settings .settings-group:visible')).toHaveCount(0);
    await page.locator('#saveCaptcha').click();
    await expect.poll(()=>saved?.enabled).toBe(false);
    expect(saved.siteKey).toBe('test-site-key');
    await page.locator('#captchaEnabled').check();
    await expect(page.locator('#captchaProvider')).toHaveValue('turnstile');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
  });
}
