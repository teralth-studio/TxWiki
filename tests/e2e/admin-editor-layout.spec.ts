import {openPagePreview} from '../helpers/editor-tools';
import {editablePage} from '../helpers/classic-editor';
import {test,expect} from '../helpers/editor-browser';

test('the public wiki never exposes authoring tabs or loads TinyMCE for an administrator',async({page,wiki})=>{
  const editorRequests:string[]=[];page.on('request',request=>{if(request.url().includes('/vendor/tinymce/')||request.url().includes('/api/admin/editor/'))editorRequests.push(request.url());});
  await page.goto(wiki.origin+'/home?tab=edit');await expect(page.getByRole('article')).toContainText('Documentation.');
  await expect(page.locator('#pageLevelTabs,#pageEditor')).toHaveCount(0);await expect(page.getByRole('navigation',{name:'Pages in this space'}).getByRole('link',{name:'Home',exact:true})).toBeVisible();expect(editorRequests).toEqual([]);
});

test('category disclosure remains public but is visually absent while editing',async({page,wiki})=>{
  const pageRecord={id:1,slug:'home',titles:{en:'Home'},content:{en:'<h1>Home</h1><p>Documentation.</p>'},category_id:7};
  const category={id:7,parent_id:null,is_open:true,names:{en:'Guides'},icon:'fa-folder'};
  await page.route('**/api/pages**',route=>route.fulfill({json:{pages:[pageRecord],categories:[category],homePageSlug:'home',page:pageRecord}}));
  await page.route('**/api/admin/pages**',route=>route.fulfill({json:{pages:[pageRecord],categories:[category],homePageSlug:'home'}}));
  await page.goto(wiki.origin+'/home');
  await expect(page.getByRole('navigation', {name:'Pages in this space'}).getByText('Guides',{exact:true})).toBeVisible();
  await wiki.edit();
  await expect(editablePage(page)).toBeVisible();
  await expect(page.getByRole('navigation', {name:'Pages in this space'}).getByText('Guides',{exact:true})).toHaveCount(0);
});

test('saved content and integrated page settings reload under the same protected admin ID',async({page,wiki})=>{
  let content={en:'<h1>Home</h1><p>Documentation.</p>'};
  await page.route('**/api/admin/pages/home',async route=>{if(route.request().method()==='PUT'){content=route.request().postDataJSON().content;return route.fulfill({json:{ok:true,slug:'home',space:'main'}});}return route.fulfill({json:{page:{id:1,slug:'home',titles:{en:'Home'},content}}});});
  const editor = editablePage(page);
  await wiki.edit();await wiki.set('<h2>Saved section</h2><p>Saved in administration.</p>');await expect(editor).toContainText('Saved section');
  await publish(page);await expect(page.getByText('Changes saved', {exact:true})).toBeVisible();await expect(page).toHaveURL(wiki.origin+'/admin/pages/edit/1?space=main');
  await page.reload();await expect(editor).toContainText('Saved in administration.');
  await expect(page.getByRole('textbox', {name:'Title *', exact:true})).toHaveValue('Home');
  await expect(page.locator('#pageLevelTabs [data-page-tab="settings"]')).toHaveCount(0);
  const settings = page.getByRole('heading', {name:'Page settings', exact:true});
  expect((await settings.boundingBox())!.y).toBeLessThan((await editor.boundingBox())!.y);
});

async function publish(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name:'Publish', exact:true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name:'Publish', exact:true }).click();
}

test('new pages default to General when categories exist and save without a category',async({page,wiki})=>{
  let savedCategoryId:string|null|undefined;
  await page.route('**/api/admin/pages*',route=>route.fulfill({json:{pages:[],categories:[{id:7,parent_id:null,names:{en:'Guides'},icon:'fa-folder'}],homePageSlug:'home'}}));
  await page.route('**/api/admin/pages/**',async route=>{
    if(route.request().method()!=='PUT')return route.continue();
    const body=route.request().postDataJSON();savedCategoryId=body.categoryId;
    return route.fulfill({json:{ok:true,slug:'uncategorized-document',space:'main',page:{id:11,slug:'uncategorized-document',titles:body.titles,content:body.content,category_id:body.categoryId}}});
  });
  await page.goto(wiki.origin+'/admin/pages/new?space=main');
  const category=page.getByRole('combobox', {name:'Category', exact:true});
  await expect(category).toHaveValue('');
  await expect(category.locator('option:checked')).toHaveText('No category');
  await expect(category.locator('option[value="7"]')).toHaveText('Guides');
  expect(await category.getAttribute('required')).toBeNull();
  await page.getByRole('textbox', {name:'Title *', exact:true}).fill('Uncategorized document');
  await expect(editablePage(page)).toBeVisible();await wiki.set('<p>General category content.</p>');
  await publish(page);await expect.poll(()=>savedCategoryId).toBeNull();
});

for(const width of [390,768,1440])for(const theme of ['light','dark'])test(`admin-only editing, a single palette and separated actions at ${width} ${theme}`,async({page,wiki})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  let previewRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/admin/pages/preview') previewRequests++;
  });
  await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme:theme as 'dark'|'light'});await wiki.edit();
  await expect(page).toHaveURL(wiki.origin+'/admin/pages/edit/1?space=main');
  const editor = editablePage(page);
  await expect(editor).toBeVisible();
  await expect(page.locator('.wiki-live-split, .wiki-editor-preview')).toHaveCount(0);
  await expect(page.locator('.admin-classic-toolbar').getByRole('menubar')).toHaveCount(1);
  await expect(page.locator('.wiki-block-insert')).toHaveCount(0);
  const content=await editor.boundingBox(),actions=await page.locator('.admin-actions').boundingBox();expect(actions!.y-content!.y-content!.height).toBeGreaterThanOrEqual(24);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(page.getByRole('heading', {name:'Page settings', exact:true})).toBeVisible();
  await expect(page.getByRole('textbox', {name:'Title *', exact:true})).toHaveValue('Home');
  await editor.fill('Administrative draft');
  expect(previewRequests).toBe(0);
  const preview = await openPagePreview(page);
  await expect(preview).toContainText('Administrative draft');
  await expect(page.getByText('Show internal notes', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await expect(editor).toBeVisible();
  await page.getByRole('link', {name:'Cancel', exact:true}).click();const dialog=page.getByRole('alertdialog');await expect(dialog).toBeVisible();await dialog.getByRole('button', {name:'Continue editing'}).click();await expect(editor).toContainText('Administrative draft');
  await expect(dialog).toHaveCount(0);expect(errors).toEqual([]);
  await page.screenshot({path:test.info().outputPath(`admin-editor-${width}-${theme}.png`),fullPage:true});
  await page.getByRole('link', {name:'Cancel', exact:true}).click();await dialog.getByRole('button', {name:'Leave without saving'}).click();await expect(page).toHaveURL(wiki.origin+'/admin/pages?space=main');
});
