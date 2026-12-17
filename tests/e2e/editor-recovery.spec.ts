import { clickEditorTool, openPagePreview } from '../helpers/editor-tools';
import { waitForClassicEditor } from '../helpers/classic-editor';
import {test,expect} from '../helpers/editor-browser';

test('draft recovery is scoped to its original language',async({page,wiki})=>{
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces:[{slug:'main',name:'Docs'}],languages:['en','es'],captcha:{enabled:false}}}));
  await page.addInitScript(()=>localStorage.setItem('txwiki:draft:wiki-toolbar:1:main:/admin/pages/edit/1:es',JSON.stringify({html:'<p>Spanish recovery only</p>',at:Date.now()})));
  await wiki.edit();
  const dialog=page.getByRole('alertdialog', { name: 'Restore the draft?' });
  const language=page.getByRole('combobox', {name:'Language', exact:true});
  await expect(dialog).toHaveCount(0);
  await language.selectOption('es');
  await dialog.getByRole('button',{name:'Restore',exact:true}).click();
  const editor = await waitForClassicEditor(page);
  await expect(editor).toContainText('Spanish recovery only');
  await language.selectOption('en');
  await expect(editor).toContainText('Documentation.');
  await expect(editor).not.toContainText('Spanish recovery only');
});

test('switching languages does not offer a draft saved by the current editor session',async({page,wiki})=>{
  await page.route('**/api/config',route=>route.fulfill({json:{site:{name:'Wiki'},spaces:[{slug:'main',name:'Docs'}],languages:['en','es'],captcha:{enabled:false}}}));
  await wiki.edit();
  const language=page.getByRole('combobox', {name:'Language', exact:true});
  await language.selectOption('es');
  const editor=await waitForClassicEditor(page);
  await wiki.set('<p>Current session Spanish draft</p>');
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('txwiki:draft:wiki-toolbar:1:main:/admin/pages/edit/1:es'))).not.toBeNull();
  await language.selectOption('en');
  await language.selectOption('es');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(editor).toContainText('Current session Spanish draft');
  await page.reload();
  await language.selectOption('es');
  await page.getByRole('alertdialog', { name: 'Restore the draft?' }).getByRole('button', { name: 'Restore' }).click();
  await expect(editor).toContainText('Current session Spanish draft');
});

test('file tree retains its inline source and hotspots support keyboard positioning', async ({page,wiki}) => {
  await wiki.edit();
  const editor = await waitForClassicEditor(page);
  await clickEditorTool(page, 'File tree');
  const source = 'project/\n  src/\n    app.js\n  README.md';
  const tree = editor.locator(':scope > [data-editor-block="Árbol de archivos"] [data-editor-field="Contenido"]');
  const [first, ...lines] = source.split('\n');
  await tree.fill(first);
  for (const line of lines) {
    await tree.press('End');
    await tree.press('Enter');
    await page.keyboard.type(line);
  }
  await editor.locator(':scope > p').last().click();
  await expect.poll(() => tree.evaluate(node => (node as HTMLElement).innerText)).toBe(source);
  await clickEditorTool(page, 'Interactive hotspots');
  const component = editor.locator(':scope > [data-editor-block="Puntos interactivos"]');
  await component.locator('[data-editor-field="Contenido"]').fill('25|40|Point|Description');
  await component.getByRole('button',{name:'Edit component: Interactive hotspots'}).click();
  const settings = page.getByRole('dialog',{name:'Interactive hotspots',exact:true});
  const imagePath = '/media/hotspots.png';
  await page.route('**'+imagePath, route => route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAWMB7gGJRbMAAAAASUVORK5CYII=','base64')}));
  await settings.getByRole('textbox',{name:'URL',exact:true}).fill(imagePath);
  await settings.getByRole('button',{name:'Save',exact:true}).click();
  await expect(settings).toHaveCount(0);
  const point=component.getByRole('button',{name:'1. Point',exact:true});
  await expect(point).toHaveAttribute('style',/left:\s*25%/);
  await point.focus();
  await expect(point).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(point).toHaveAttribute('style',/left:\s*26%/);
  const preview=await openPagePreview(page);
  await expect(preview.getByRole('button',{name:'1. Point',exact:true})).toHaveAttribute('style',/left:\s*26%/);
});
