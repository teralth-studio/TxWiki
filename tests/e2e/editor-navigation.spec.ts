import {clickEditorTool} from '../helpers/editor-tools';
import{test,expect}from'../helpers/editor-browser';
test('previous and next navigation follows visible page order below reactions without exposing drafts',async({page,wiki})=>{
  const pages=[{id:1,slug:'home',titles:{en:'Home'}},{id:2,slug:'guide',titles:{en:'A very long page title '.repeat(8)}},{id:3,slug:'draft',titles:{en:'Private'},publication_status:'draft'}];
  await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages,categories:[],homePageSlug:'home',page:{...pages[0],content:{en:'<h1>Home</h1><p>Text</p>'}}}}));
  await page.goto(wiki.origin+'/home');const nav=page.locator('#pagePreviousNext');await expect(nav).toBeVisible();await expect(nav.locator('a')).toHaveCount(1);await expect(nav.locator('a')).toHaveAttribute('href','/guide');
  expect(await page.locator('#reactions').evaluate(node=>node.nextElementSibling?.id)).toBe('pagePreviousNext');
  await page.setViewportSize({width:390,height:844});const box=await nav.boundingBox();expect(box!.width).toBeLessThanOrEqual(390);
  const title=nav.locator('.wiki-page-navigation-next .wiki-page-navigation-text'),arrow=nav.locator('.wiki-page-navigation-next .wiki-page-navigation-arrow');
  await expect(title).toBeVisible();await expect(arrow).toHaveText('→');await expect(arrow).toBeVisible();
  const titleBox=await title.boundingBox(),arrowBox=await arrow.boundingBox();expect(titleBox!.x+titleBox!.width).toBeLessThanOrEqual(arrowBox!.x);expect(arrowBox!.width).toBeGreaterThan(0);
  await expect(nav).not.toContainText('Private');
});
test('CodeMirror renders ten thousand source lines with bounded DOM and preserves every line',async({page,wiki})=>{await wiki.edit();await clickEditorTool(page,"Source code");await expect(page.locator('.cm-editor')).toBeVisible();const result=await page.evaluate(()=>{const host=document.createElement('div');host.style.cssText='height:400px;width:800px;position:fixed;top:0;left:0;';document.body.append(host);const source=Array.from({length:12000},(_,i)=>'<p>Line '+i+'</p>').join('\n');const editor=(window as any).TxWikiSource.create({parent:host,text:source,settings:{lineNumbers:true}});const output={same:editor.getValue()===source,lines:host.querySelectorAll('.cm-line').length};editor.destroy();host.remove();return output;});expect(result.same).toBe(true);expect(result.lines).toBeLessThan(1000);});
