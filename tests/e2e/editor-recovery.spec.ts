import {clickEditorTool,closeEditorToolbarOverflow} from '../helpers/editor-tools';
import {test,expect} from '../helpers/editor-browser';

test('draft recovery is scoped to its original language',async({page,wiki})=>{
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces:[{slug:'main',name:'Docs'}],languages:['en','es'],captcha:{enabled:false}}}));
  await page.addInitScript(()=>localStorage.setItem('txwiki:draft:wiki-toolbar:1:main:/admin/pages/edit/1:es',JSON.stringify({html:'<p>Spanish recovery only</p>',at:Date.now()})));
  await wiki.edit();await expect(page.locator('.tox-dialog')).toHaveCount(0);
  await page.locator('#editLanguage').selectOption('es');
  const dialog=page.locator('.tox-dialog');await expect(dialog).toContainText('Restore the draft');await dialog.getByRole('button',{name:'Yes',exact:true}).click();
  await page.getByRole('tab',{name:'Edit',exact:true}).click();await expect(page.locator('#editContent')).toContainText('Spanish recovery only');
  await page.locator('#editLanguage').selectOption('en');
  await expect(page.locator('#editContent')).toContainText('Documentation.');await expect(page.locator('#editContent')).not.toContainText('Spanish recovery only');
});

test('switching languages does not offer a draft saved by the current editor session',async({page,wiki})=>{
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces:[{slug:'main',name:'Docs'}],languages:['en','es'],captcha:{enabled:false}}}));
  await wiki.edit();
  await page.locator('#editLanguage').selectOption('es');
  await wiki.set('<p>Current session Spanish draft</p>');
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('txwiki:draft:wiki-toolbar:1:main:/admin/pages/edit/1:es'))).not.toBeNull();
  await page.locator('#editLanguage').selectOption('en');
  await page.locator('#editLanguage').selectOption('es');
  await expect(page.locator('.tox-dialog')).toHaveCount(0);
  await expect(page.locator('#editContent')).toContainText('Current session Spanish draft');
});

test('file-tree dialog retains its source and hotspots support keyboard positioning',async({page,wiki})=>{
  await wiki.edit();await clickEditorTool(page,"Insert");await page.getByRole('menuitem',{name:'File tree',exact:true}).click();
  let dialog=page.locator('.tox-dialog');const source='project/\n  src/\n    app.js\n  README.md';await dialog.getByRole('textbox').fill(source);await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await closeEditorToolbarOverflow(page);const fileTree=page.locator('#editContent .wiki-file-tree');await fileTree.evaluate(element=>element.scrollIntoView({block:'center'}));await fileTree.click();await clickEditorTool(page,"Insert");await page.getByRole('menuitem',{name:'File tree',exact:true}).click();await expect(dialog.getByRole('textbox')).toHaveValue(source);await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await clickEditorTool(page,"Insert");await page.getByRole('menuitem',{name:'Image hotspots',exact:true}).click();dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'Image',exact:true}).fill(wiki.origin+'/test-image.svg');await dialog.getByRole('textbox',{name:'Alt text',exact:true}).fill('Diagram');await dialog.locator('.wiki-hotspot-editor img').click({position:{x:100,y:60}});
  const point=dialog.getByRole('button',{name:'Point 1',exact:true});await expect(point).toBeVisible();const before=await point.evaluate(el=>parseFloat(el.style.left));await point.focus();await page.keyboard.press('ArrowRight');await expect.poll(()=>point.evaluate(el=>parseFloat(el.style.left))).toBeCloseTo(before+1,1);
  await dialog.getByRole('button',{name:'Save',exact:true}).click();await expect(page.locator('#editContent [data-hotspot-x]')).toHaveCount(1);
});
