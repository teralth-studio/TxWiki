import {clickEditorTool} from '../helpers/editor-tools';
import{test,expect}from'../helpers/editor-browser';
test('previous and next navigation follows visible page order below reactions without exposing drafts',async({page,wiki})=>{
  const pages=[{id:1,slug:'home',titles:{en:'Home'}},{id:2,slug:'guide',titles:{en:'LongPageTitleWithoutSpaces'.repeat(6)}},{id:3,slug:'draft',titles:{en:'Private'},publication_status:'draft'}];
  await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages,categories:[],homePageSlug:'home',page:{...pages[0],content:{en:'<h1>Home</h1><p>Text</p>'}}}}));
  await page.goto(wiki.origin+'/home');const nav=page.getByRole('navigation',{name:'Previous and next page'});await expect(nav).toBeVisible();await expect(nav.locator('a')).toHaveCount(1);await expect(nav.locator('a')).toHaveAttribute('href','/guide');
  expect(await page.getByRole('region',{name:'Was this page helpful?'}).evaluate(node=>node.nextElementSibling?.getAttribute('aria-label')==='Previous and next page')).toBe(true);
  await page.setViewportSize({width:390,height:844});const box=await nav.boundingBox();expect(box!.width).toBeLessThanOrEqual(390);
  const title=nav.locator('a span.font-medium'),arrow=nav.locator('a svg');
  await expect(title).toBeVisible();await expect(arrow).toBeVisible();
  const titleBox=await title.boundingBox(),arrowBox=await arrow.boundingBox();expect(titleBox!.y).toBeGreaterThan(arrowBox!.y);expect(arrowBox!.width).toBeGreaterThan(0);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const { lines, fits } = await title.evaluate(node => {
      const card = node.closest('a')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(node);
      const fragments = Array.from(range.getClientRects());
      return {
        lines: fragments.length,
        fits: fragments.every(fragment => fragment.left >= card.left && fragment.right <= card.right),
      };
    });
    expect(lines).toBeGreaterThan(1);
    expect(fits).toBe(true);
  }
  await expect(nav).not.toContainText('Private');
});
test('source editor keeps a large document editable without creating a node per line', async ({page,wiki}) => {
  await wiki.edit();
  await clickEditorTool(page, 'Source code');
  const dialog = page.getByRole('dialog', {name:'Source code'});
  const source = dialog.getByRole('textbox', {name:'Source code'});
  const lines = Array.from({length: 12000}, (_, index) => '<p>Line ' + index + '</p>').join('\n');
  await source.evaluate((node, value) => {
    const textarea = node as HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.focus();
    textarea.setSelectionRange(value.length, value.length);
  }, lines);
  await source.press('Enter');
  await page.keyboard.insertText('<p>Last line</p>');
  expect(await source.inputValue() === lines + '\n<p>Last line</p>').toBe(true);
  expect(await source.locator('*').count()).toBeLessThan(1000);
  await source.press('Escape');
  await expect(dialog).toBeHidden();
});
