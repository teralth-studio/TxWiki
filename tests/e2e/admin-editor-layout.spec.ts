import {openEditorPalette,openPagePreview} from '../helpers/editor-tools';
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
  await expect(page.locator('html > body')).toHaveClass(/wiki-editing/);
  await expect(page.getByRole('navigation', {name:'Pages in this space'}).getByText('Guides',{exact:true})).toHaveCount(0);
});

test('saved content and integrated page settings reload under the same protected admin ID',async({page,wiki})=>{
  let content={en:'<h1>Home</h1><p>Documentation.</p>'};
  await page.route('**/api/admin/pages/home',async route=>{if(route.request().method()==='PUT'){content=route.request().postDataJSON().content;return route.fulfill({json:{ok:true,slug:'home',space:'main'}});}return route.fulfill({json:{page:{id:1,slug:'home',titles:{en:'Home'},content}}});});
  await wiki.edit();await wiki.set('<h2>Saved section</h2><p>Saved in administration.</p>');await expect(page.locator('#editContent')).toContainText('Saved section');
  await page.locator('#savePage').click();await expect(page.locator('.Toastify__toast')).toContainText('Page saved');await expect(page).toHaveURL(wiki.origin+'/admin/pages/edit/1?space=main');
  await page.reload();await expect(page.locator('#savePage')).toBeEnabled();await expect(page.locator('#editContent')).toContainText('Saved in administration.');
  await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();await expect(page.locator('#editTitle')).toHaveValue('Home');
  await expect(page.locator('#pageLevelTabs [data-page-tab="settings"]')).toHaveCount(0);
  expect(await page.locator('#pageEditorSettingsPanel').evaluate(settings=>(settings.compareDocumentPosition(document.querySelector('#editContent')!)&Node.DOCUMENT_POSITION_FOLLOWING)!==0)).toBe(true);
});

test('new pages default to General when categories exist and save without a category',async({page,wiki})=>{
  let savedCategoryId:string|null|undefined;
  await page.route('**/api/admin/pages*',route=>route.fulfill({json:{pages:[],categories:[{id:7,parent_id:null,names:{en:'Guides'},icon:'fa-folder'}],homePageSlug:'home'}}));
  await page.route('**/api/admin/pages/**',async route=>{
    if(route.request().method()!=='PUT')return route.continue();
    const body=route.request().postDataJSON();savedCategoryId=body.categoryId;
    return route.fulfill({json:{ok:true,slug:'uncategorized-document',space:'main',page:{id:11,slug:'uncategorized-document',titles:body.titles,content:body.content,category_id:body.categoryId}}});
  });
  await page.goto(wiki.origin+'/admin/pages?space=main');await page.locator('#newPage').click();
  const category=page.locator('#editCategory');await expect(category).toHaveValue('');expect(await category.getAttribute('required')).toBeNull();
  await page.locator('#editTitle').fill('Uncategorized document');await wiki.set('<p>General category content.</p>');
  await page.locator('#savePage').click();await expect.poll(()=>savedCategoryId).toBeNull();
});

for(const width of [390,768,1440])for(const theme of ['light','dark'])test(`admin-only editing, a single palette and separated actions at ${width} ${theme}`,async({page,wiki})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  let previewRequests = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/admin/pages/preview') previewRequests++;
  });
  await page.setViewportSize({width,height:1000});await wiki.edit();if(theme==='light')await page.locator('#themeToggle').click();
  await expect(page).toHaveURL(wiki.origin+'/admin/pages/edit/1?space=main');await expect(page.locator('body.admin-mode')).toBeAttached();await expect(page.locator('articleWrap').first()).toBeHidden();
  const editor = page.locator('#adminPanel #editContent');
  await expect(editor).toBeVisible();
  await expect(page.locator('.wiki-live-split, .wiki-editor-preview')).toHaveCount(0);
  expect(await editor.evaluate(node => Math.abs(node.getBoundingClientRect().width -
    node.closest('.editor-page-content')!.getBoundingClientRect().width))).toBeLessThanOrEqual(1);
  await expect(page.locator('.wiki-tinymce-toolbar, .tox-menubar')).toHaveCount(0);
  const palette = await openEditorPalette(page);
  for (const name of ['Strikethrough', 'Font family', 'Align left', 'Markdown', 'Source code'])
    await expect(palette.getByRole('button', { name, exact: true })).toBeAttached();
  await page.keyboard.press('Escape');
  const content=await page.locator('#editContent').boundingBox(),actions=await page.locator('.editor-page-actions').boundingBox();expect(actions!.y-content!.y-content!.height).toBeGreaterThanOrEqual(24);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();await expect(page.locator('#editTitle')).toHaveValue('Home');
  await editor.fill('Administrative draft');
  expect(previewRequests).toBe(0);
  const preview = await openPagePreview(page);
  await expect(preview).toContainText('Administrative draft');
  await expect(editor).toBeHidden();
  await expect(page.getByText('Show internal notes', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(editor).toBeVisible();
  await page.locator('#cancelEditor').click();const dialog=page.locator('dialog.tx-dialog');await expect(dialog).toBeVisible();await dialog.locator('.dialog-cancel').click();await expect(page.locator('#editContent')).toContainText('Administrative draft');
  await expect(dialog).toHaveCount(0);expect(errors).toEqual([]);await expect(page.locator('#fatalBox')).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath(`admin-editor-${width}-${theme}.png`),fullPage:true});
  await page.locator('#cancelEditor').click();await dialog.locator('.dialog-confirm').click();await expect(page).toHaveURL(wiki.origin+'/admin/pages?space=main');await expect(page.locator('#newPage')).toBeVisible();
});
