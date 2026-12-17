import {clickEditorTool,closeEditorPalette,openPagePreview,setEditorSource} from '../helpers/editor-tools';
import {waitForClassicEditor} from '../helpers/classic-editor';
import {ADMIN_EN} from '../../custom/templates/default/src/lib/admin/translations';
import {test,expect}from'@playwright/test';
import fs from'node:fs/promises';
import{startWikiEditorServer,fixturePage}from'../helpers/wiki-editor-server';
let fixture:any;
test.beforeAll(async()=>{fixture=await startWikiEditorServer();});test.afterAll(async()=>fixture.close());
test.beforeEach(async({page})=>{await page.addInitScript(()=>{localStorage.setItem('txwiki.admin.lang','en');document.cookie='teralth_cookie_consent=accepted; path=/';(window as any).__copies=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>(window as any).__copies.push(value)},configurable:true});});});
const code=(name='sample.yaml',language='yaml',text='name: example\nactive: true')=>'<div class="wiki-code-group"><div class="wiki-code-file" data-filename="'+name+'" data-language="'+language+'" data-collapsed="auto" data-wrap="auto" data-line-numbers="true" data-highlight="2"><p class="wiki-code-label">'+name+'</p><pre><code class="language-'+language+'">'+text+'</code></pre></div></div>';
async function edit(page){await page.goto(fixture.origin+'/admin/pages/edit/1?space=main');await waitForClassicEditor(page);}
async function publish(page) {
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Publish', exact: true }).click();
}
async function setHtml(page,html){await page.evaluate(html=>{const editor=(window as any).tinymce.get(document.querySelector<HTMLElement>('[data-tinymce-mount]')!.id);editor.setContent(html);editor.dispatch('change');},html);}
const preview = openPagePreview;
for(const theme of['dark','light'])for(const width of[390,1440])test(`nested mandatory blocks render and round-trip at ${width} ${theme}`,async({page})=>{
  await page.setViewportSize({width,height:900});await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);await edit(page);
  const html='<h1 id="wiki-h-cafe-guide">🌍 Café guide</h1><div class="hint wiki-callout custom" data-callout="custom" data-color="#ffffff" data-icon="fa-lightbulb"><div class="wiki-callout-heading"><strong class="wiki-callout-title">A custom callout</strong></div><div class="hint-body"><blockquote><details class="wiki-spoiler" data-open="true" open><summary>Nested details</summary><div class="spoiler-body"><h2 id="wiki-h-nested-heading">✨ Nested heading</h2>'+code()+'<table><tr><th colspan="2">Header</th></tr><tr><td>One</td><td>Two</td></tr></table></div></details></blockquote></div></div><h2 id="wiki-h-nested-heading-2">✨ Nested heading</h2><details class="wiki-api" data-method="POST" data-path="/api/items/{id}" data-base-url="https://example.com" data-open="true" open><summary><span class="wiki-api-method">POST</span><code class="wiki-api-path">/api/items/{id}</code><strong class="wiki-api-title">Create item</strong></summary><div class="wiki-api-body"><h3 id="wiki-h-request-body">Request body</h3><p>Describe the request.</p>'+code('request.json','json','{&quot;active&quot;:true}')+'</div></details><div class="wiki-card-grid" data-columns="3"><a class="external-link-card wiki-linkcard" href="https://example.com" target="_blank" rel="noopener noreferrer"><span><strong>External resource</strong><small>Description</small></span></a><a class="external-link-card wiki-linkcard" href="/home"><span><strong>Internal page</strong></span></a></div>';
  await setEditorSource(page,html);
  const ids=await page.locator('[data-tinymce-mount] h1,[data-tinymce-mount] h2,[data-tinymce-mount] h3').evaluateAll(nodes=>nodes.map(node=>node.id));expect(new Set(ids).size).toBe(ids.length);expect(ids[0]).toBe('wiki-h-cafe-guide');
  const originalEditor=await page.evaluate(()=>(window as any).tinymce.get(document.querySelector<HTMLElement>('[data-tinymce-mount]')!.id).id);
  const frame=await preview(page);
  await expect(frame).toContainText('✨ Nested heading');
  await expect(frame.locator('[data-callout=custom]')).toBeVisible();await expect(frame.locator('.wiki-spoiler')).toHaveAttribute('open','');await expect(frame.locator('.wiki-api')).toContainText('POST');
  await expect(frame.locator('pre')).toHaveCount(2);await expect(frame.locator('pre .bg-\\(--syn-mark\\)').first()).toBeVisible();
  const color=await frame.locator('[data-callout=custom]').evaluate(node=>getComputedStyle(node).borderInlineStartColor);expect(color.trim()).not.toBe('');
  await frame.locator('.wiki-api').getByRole('button',{name:'Copy',exact:true}).first().click();await expect.poll(()=>page.evaluate(()=>(window as any).__copies.at(-1))).toBe('https://example.com/api/items/{id}');
  const grid=await frame.locator('.wiki-card-grid').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length);expect(grid).toBe(width===390?1:3);
  await expect(frame.locator('blockquote')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.locator('.wiki-editor-preview').screenshot({path:test.info().outputPath('mandatory-preview.png')});
  await page.getByRole('dialog',{name:'Preview',exact:true}).getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:theme==='dark'?'Light theme':'Dark theme',exact:true}).click();
  if (theme==='dark') await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  else await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expect(await preview(page)).toContainText('✨ Nested heading');
  await page.getByRole('dialog',{name:'Preview',exact:true}).getByRole('button',{name:'Close',exact:true}).click();
  expect(await page.evaluate(()=>(window as any).tinymce.get(document.querySelector<HTMLElement>('[data-tinymce-mount]')!.id).id)).toBe(originalEditor);
  const request=page.waitForRequest(req=>req.method()==='PUT');await publish(page);const stored=(await request).postDataJSON().content.en;
  expect(stored).toContain('data-callout="custom"');expect(stored).toContain('data-filename="sample.yaml"');expect(stored).toContain('data-method="POST"');expect(stored).toContain('colspan="2"');expect(stored).not.toMatch(/data-mce-|data-wiki-ui|wiki-code-tabs|wiki-code-heading/);
  await page.route('**/api/admin/pages/home',route=>route.fulfill({json:{page:{...fixturePage,content:{en:stored}}}}));await page.reload();await waitForClassicEditor(page);expect(await page.locator('[data-tinymce-mount] h1,[data-tinymce-mount] h2,[data-tinymce-mount] h3').evaluateAll(nodes=>nodes.map(node=>node.id))).toEqual(ids);
  await page.screenshot({path:test.info().outputPath('mandatory-blocks.png')});
});
test('code tabs copy and download complete diff text while collapsed, with safe file names',async({page})=>{
  await edit(page);const source=Array.from({length:40},(_,i)=>(i%2?'-':'+')+'line '+i).join('\n');const first=code('change.diff','diff',source),second=code('main.js','javascript','console.log(&quot;Hello&quot;)');await setHtml(page,first.replace('</div></div>','</div>'+second.replace('<div class="wiki-code-group">','')));
  const frame=await preview(page);
  const files=frame.getByRole('tablist', { name: 'Files' });
  const expand=frame.getByRole('button',{name:/Show \d+ more lines/});
  await expect(files.getByRole('tab')).toHaveCount(2);
  await expect(expand).toHaveAttribute('aria-expanded','false');
  await expect(frame.locator('pre')).not.toContainText('line 39');
  await frame.getByRole('button',{name:'Copy',exact:true}).click();
  const expected=source.split('\n').map(line=>line.slice(1)).join('\n');
  await expect.poll(()=>page.evaluate(()=>(window as any).__copies.at(-1))).toBe(expected);
  const downloadPromise=page.waitForEvent('download');
  await frame.getByRole('button',{name:'Download change.diff',exact:true}).click();
  const download=await downloadPromise;
  expect(download.suggestedFilename()).toBe('change.diff');
  expect(await fs.readFile((await download.path())!,'utf8')).toBe(expected);
  await expand.click();
  await expect(frame.locator('pre')).toContainText('line 39');
  const secondTab=files.getByRole('tab',{name:'main.js',exact:true});
  await secondTab.click();
  await expect(secondTab).toHaveAttribute('aria-selected','true');
  await expect(frame.locator('pre')).toContainText('console.log("Hello")');
  await expect(frame.locator('pre')).not.toContainText('line 39');
});
const blockName = (name: string) => ADMIN_EN[name] || name;

async function insertBlock(page, name: string) {
  await clickEditorTool(page, blockName(name));
  const edit = page.getByRole('button', { name: 'Edit component: ' + blockName(name), exact: true }).last();
  await expect(edit).toBeAttached();
  return { edit, widget: edit.locator('xpath=ancestor::*[@data-editor-block][1]') };
}

test('callout, FAQ and card keep their content and configuration independently editable', async ({page}) => {
  await edit(page);
  const callout = await insertBlock(page, 'Aviso');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await callout.widget.getByRole('textbox', {name:'Title', exact:true}).fill('A custom callout');
  await callout.edit.click();
  const settings = page.getByRole('dialog', {name:'Hint', exact:true});
  await expect(settings.getByRole('textbox', {name:'Title', exact:true})).toHaveCount(0);
  await settings.getByRole('combobox', {name:'Variant'}).selectOption('warning');
  await settings.getByRole('button', {name:'Save', exact:true}).click();
  await expect(settings).toHaveCount(0);
  await expect(callout.widget).toContainText('A custom callout');
  await expect(callout.widget.locator('[data-callout="warning"]')).toHaveCount(1);

  const faq = await insertBlock(page, 'Acordeón');
  await faq.edit.click();
  const faqSettings = page.getByRole('dialog', {name:blockName('Acordeón'), exact:true});
  await expect(faqSettings).toBeVisible();
  await faqSettings.getByRole('button', {name:'Close', exact:true}).click();
  await expect(faqSettings).toHaveCount(0);
  await expect(faq.widget).toBeVisible();

  const card = await insertBlock(page, 'Tarjeta');
  await card.widget.getByRole('textbox', {name:'Title', exact:true}).fill('Resource');
  await card.edit.click();
  const cardSettings = page.getByRole('dialog', {name:blockName('Tarjeta'), exact:true});
  const destination = cardSettings.getByRole('textbox', {name:'Destination'});
  await destination.fill('https://example.com/');
  await cardSettings.getByRole('button', {name:'Save', exact:true}).click();
  const frame = await preview(page);
  const link = frame.getByRole('link', {name:/Resource/});
  await expect(link).toHaveAttribute('href','https://example.com/');
  await expect(link).toHaveAttribute('rel', /noreferrer/);
});

for (const width of [390, 1440]) test(`component settings group related fields and fit ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await edit(page);
  const block = await insertBlock(page, 'Aviso');
  await block.edit.click();
  const dialog = page.getByRole('dialog', { name: 'Hint', exact: true });
  await expect(dialog.getByText('Component settings', { exact: true })).toBeVisible();
  const variant = await dialog.getByRole('combobox', { name: 'Variant', exact: true }).boundingBox();
  const icon = await dialog.getByRole('combobox', { name: 'Icon', exact: true }).boundingBox();
  expect(icon!.y).toBeGreaterThanOrEqual(variant!.y + variant!.height);
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  await page.screenshot({ path: test.info().outputPath('insert-callout.png') });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('callout variants apply through component settings', async ({page}) => {
  await edit(page);
  const {edit: editHint, widget} = await insertBlock(page, 'Aviso');
  const dialog = page.getByRole('dialog', {name:'Hint', exact:true});
  await expect(dialog).toHaveCount(0);
  for (const variant of ['success','info','warning','error']) {
    await editHint.click();
    await dialog.getByRole('combobox', {name:'Variant'}).selectOption(variant);
    await dialog.getByRole('button', {name:'Save', exact:true}).click();
    await expect(widget.locator(`[data-callout="${variant}"]`)).toHaveCount(1);
  }
});

test('insertion and editing tools use the native menus', async ({ page }) => {
  await edit(page);
  const menu = page.getByRole('menubar');
  for (const name of ['File','Edit','View','Insert','Format','Tools','Table','Help'])
    await expect(menu.getByRole('menuitem', {name, exact:true})).toBeVisible();
  await expect(page.locator('.wiki-block-insert')).toHaveCount(0);
  const {widget} = await insertBlock(page, 'Diagrama Mermaid');
  await expect(widget.getByRole('textbox', {name:blockName('Fuente Mermaid')})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
for(const theme of ['dark','light'])test(`image uploads stay inline and configuration uses ${theme} theme surfaces`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
  await edit(page);
  const {edit: configure, widget}=await insertBlock(page,'Imagen de bloque');
  const picker=widget.locator('input[type=file]');
  await expect(picker).toBeVisible();
  await expect(picker).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await configure.click();
  const dialog=page.getByRole('dialog',{name:'Block image',exact:true});
  await expect(dialog.locator('input[type=file]')).toHaveCount(0);
  const field=dialog.getByRole('textbox',{name:'URL',exact:true});
  const colors=await field.evaluate(node=>{
    const probe=document.createElement('span');
    probe.style.backgroundColor='var(--card)';
    document.body.append(probe);
    const surface=getComputedStyle(probe).backgroundColor;
    probe.remove();
    return{
      background:getComputedStyle(node).backgroundColor,
      dark:document.documentElement.classList.contains('dark'),surface,
    };
  });
  expect(colors.dark).toBe(theme==='dark');
  expect(colors.background).toBe(colors.surface);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(dialog).toHaveCount(0);
});
test('native formatting preserves the selected text and can be undone', async ({ page }) => {
  await edit(page);
  await setEditorSource(page, '<p>Format this text</p>');
  const paragraph = page.locator('[data-tinymce-mount] p');
  await paragraph.click();
  await paragraph.evaluate(node => {
    const selection = window.getSelection()!;
    selection.selectAllChildren(node);
  });
  await clickEditorTool(page, 'Bold');
  await expect(paragraph.locator('strong')).toHaveText('Format this text');
  await clickEditorTool(page, 'Undo');
  await expect(paragraph).toHaveText('Format this text');
  await expect(paragraph.locator('strong')).toHaveCount(0);
  await paragraph.evaluate(node => {
    const tiny=(window as any).tinymce.get(node.closest<HTMLElement>('[data-tinymce-mount]')!.id);
    tiny.selection.select(node,true);
    tiny.execCommand('ForeColor',false,'#bb4455');
  });
  await expect(paragraph.locator('span')).toHaveCSS('color', 'rgb(187, 68, 85)');
});
for(const theme of ['dark','light'])test(`inline code is readable in ${theme} admin editor`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
  await edit(page);
  await setHtml(page,'<p>Set <code>HEIGHT=1</code> to configure the block.</p>');
  const code=page.locator('[data-tinymce-mount] code');
  const styles=await code.evaluate(node=>{
    const probe=document.createElement('span');
    document.body.append(probe);
    probe.style.backgroundColor='var(--code-bg)';
    const background=getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor='var(--border)';
    const border=getComputedStyle(probe).backgroundColor;
    probe.style.color='var(--foreground)';
    const color=getComputedStyle(probe).color;
    probe.remove();
    return{background:getComputedStyle(node).backgroundColor,border:getComputedStyle(node).borderTopColor,color:getComputedStyle(node).color,fontFamily:getComputedStyle(node).fontFamily,expectedBackground:background,expectedBorder:border,expectedColor:color};
  });
  expect(styles.background).toBe(styles.expectedBackground);
  expect(styles.border).toBe(styles.expectedBorder);
  expect(styles.color).toBe(styles.expectedColor);
  expect(styles.fontFamily).toContain('ui-monospace');
});
test('Enter and Shift+Enter keep new lines inside structured components', async ({ page }) => {
  await edit(page);
  for (const [name, field] of [['Aviso','Contenido'],['Bloque de código','Contenido'],['Desplegable','Contenido'],['Columnas','Textos']]) {
    const {widget} = await insertBlock(page, name);
    const content = widget.locator('[data-editor-field="' + field + '"]').first();
    await content.fill('First line');
    await content.press('End');
    await content.press('Enter');
    await page.keyboard.type('Second line');
    await content.press('Shift+Enter');
    await page.keyboard.type('Third line');
    await expect.poll(() => content.evaluate(element => (element as HTMLElement).innerText.replace(/\n+/g, '\n'))).toBe('First line\nSecond line\nThird line');
    await page.locator('[data-tinymce-mount] > p').last().click();
  }
});
for(const theme of ['dark','light'])test(`callout info color matches between editor and public preview in ${theme}`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
  await edit(page);
  const {widget}=await insertBlock(page,'Aviso');
  await widget.getByRole('textbox',{name:'Title',exact:true}).fill('Information');
  const editorCallout=widget.locator('[data-callout="info"]');
  const palette=node=>{
    const style=getComputedStyle(node);
    const probe=document.createElement('span');
    probe.style.background='var(--info-soft)';
    probe.style.color='var(--info)';
    document.body.append(probe);
    const expected=getComputedStyle(probe);
    const result={background:style.backgroundColor,edge:style.borderInlineStartColor,expectedBackground:expected.backgroundColor,expectedEdge:expected.color};
    probe.remove();
    return result;
  };
  const editorColors=await editorCallout.evaluate(palette);
  const frame=await preview(page);
  const previewCallout=frame.locator('[data-callout="info"]');
  await expect(previewCallout).toContainText('Information');
  expect(await previewCallout.evaluate(palette)).toEqual(editorColors);
  expect(editorColors.background).toBe(editorColors.expectedBackground);
  expect(editorColors.edge).toBe(editorColors.expectedEdge);
});
for(const theme of ['dark','light'])test(`character and emoji dialogs follow the ${theme} theme`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
  await edit(page);
  for(const tool of ['Special character','Emojis']){
    await clickEditorTool(page,tool);
    const dialog=page.locator('.tox-dialog');
    await expect(dialog).toBeVisible();
    const navItem=dialog.locator('.tox-tab').first();
    await expect(navItem).toBeVisible();
    const textColor=await navItem.evaluate(node=>getComputedStyle(node).color);
    const expectedColor=await page.locator('html > body').evaluate(node=>getComputedStyle(node).color);
    expect(textColor).toBe(expectedColor);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});
for(const theme of ['dark','light'])test(`callout type selector follows the ${theme} theme`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
  await edit(page);
  const {edit: editHint,widget}=await insertBlock(page,'Aviso');
  await editHint.click();
  const dialog=page.getByRole('dialog',{name:'Hint',exact:true});
  await expect(dialog).toBeVisible();
  const typeSelector=dialog.getByRole('combobox',{name:'Variant',exact:true});
  const colors=await typeSelector.evaluate(node=>{
    const probe=document.createElement('span');
    probe.style.backgroundColor='var(--card)';
    probe.style.color='var(--foreground)';
    document.body.append(probe);
    const colors={background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color,expectedBackground:getComputedStyle(probe).backgroundColor,expectedColor:getComputedStyle(probe).color};
    probe.remove();
    return colors;
  });
  expect(colors.background).toBe(colors.expectedBackground);
  expect(colors.color).toBe(colors.expectedColor);
  await typeSelector.selectOption('warning');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(widget.locator('[data-callout="warning"]')).toHaveCount(1);
});
for(const theme of ['dark','light'])test(`selected character categories use an underline in ${theme} mode`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('txwiki.theme',theme),theme);
  await edit(page);
  await clickEditorTool(page,'Special character');
  const dialog=page.locator('.tox-dialog');
  const category=dialog.getByRole('tab',{name:'Mathematical',exact:true});
  await category.click();
  await expect(category).toHaveAttribute('aria-selected','true');
  const styles=await category.evaluate(node=>({background:getComputedStyle(node).backgroundColor,decoration:getComputedStyle(node).textDecorationLine}));
  expect(styles.background).toBe('rgba(0, 0, 0, 0)');
  expect(styles.decoration).toContain('underline');
});
test('OpenAPI imports parameters, schemas and examples as editable content', async ({ page }) => {
  await edit(page);
  await clickEditorTool(page, 'OpenAPI');
  const dialog = page.getByRole('region', { name: 'OpenAPI', exact: true });
  const spec = { openapi: '3.0.3', paths: { '/items': { post: {
    parameters: [{ in: 'query', name: 'limit', description: 'Maximum item count' }],
    requestBody: { content: { 'application/json': { schema: { type: 'object' }, example: { title: 'New item' } } } },
    responses: { '201': { description: 'Created', content: { 'application/json': { example: { id: 1 } } } } },
  } } } };
  await dialog.getByRole('textbox', { name: 'JSON or YAML', exact: true }).fill(JSON.stringify(spec));
  await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(dialog).toContainText('Select endpoints');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  const endpoint = page.locator('[data-tinymce-mount] .wiki-api');
  await expect(endpoint).toContainText('Maximum item count');
  await expect(endpoint.locator('pre')).toHaveCount(3);
  await expect(endpoint.locator('pre').nth(0)).toContainText('"type": "object"');
  await expect(endpoint.locator('pre').nth(1)).toContainText('"title": "New item"');
  await expect(endpoint.locator('pre').nth(2)).toContainText('"id": 1');
  const parameter = endpoint.locator('li').filter({ hasText: 'Maximum item count' });
  await parameter.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' per request');
  await expect(parameter).toContainText('Maximum item count per request');
});

test('OpenAPI JSON and YAML import previews selected endpoints without resolving references',async({page})=>{
  await edit(page);await clickEditorTool(page, 'OpenAPI');const dialog=page.getByRole('region',{name:'OpenAPI',exact:true});await dialog.getByRole('textbox',{name:'JSON or YAML',exact:true}).fill('openapi: 3.0.3\npaths:\n  /items:\n    get:\n      tags: [Items]\n      summary: List items\n      responses:\n        "200":\n          description: Success\n    post:\n      tags: [Items]\n      summary: Create item\n');await dialog.getByRole('button',{name:'Continue',exact:true}).click();await expect(dialog).toContainText('Select endpoints');await dialog.getByRole('checkbox',{name:'POST /items — Create item',exact:true}).uncheck();await expect(dialog.getByRole('checkbox',{name:'POST /items — Create item',exact:true})).not.toBeChecked();await dialog.getByRole('button',{name:'Import',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.locator('[data-tinymce-mount] .wiki-api')).toHaveCount(1);await expect(page.locator('[data-tinymce-mount] .wiki-api')).toHaveAttribute('data-method','GET');
  const response=await page.request.post(fixture.origin+'/api/admin/editor/import/openapi',{data:{source:'{"swagger":"2.0","paths":{"/legacy":{"get":{"summary":"Legacy"}}}}'}});
  expect(response.ok()).toBe(true);
  expect((await response.json()).endpoints[0].path).toBe('/legacy');
});
test('code file sets retain inline content and per-file wrapping', async ({page}) => {
  await edit(page);
  const {edit: configure, widget}=await insertBlock(page,'Conjunto de archivos');
  await widget.locator('[data-editor-field="Contenido"]').fill('key: value');
  await widget.locator('[data-editor-field="Contenido alternativo"]').fill('console.log("Hello")');
  await configure.click();
  const dialog=page.getByRole('dialog',{name:'File set',exact:true});
  await dialog.getByRole('textbox',{name:'File name',exact:true}).fill('../../first.yaml');
  await dialog.getByRole('combobox',{name:'Language',exact:true}).selectOption('YAML');
  await dialog.getByRole('textbox',{name:'Alternate filename',exact:true}).fill('second.js');
  await dialog.getByRole('combobox',{name:'Alternate language',exact:true}).selectOption('JavaScript');
  await dialog.getByRole('switch',{name:'Wrap lines in the second file',exact:true}).check();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  const rendered=await preview(page);
  const files=rendered.getByRole('tablist',{name:'Files',exact:true});
  await expect(files.getByRole('tab')).toHaveText(['first.yaml','second.js']);
  const wrap=rendered.getByRole('button',{name:'Wrap lines',exact:true});
  await expect(wrap).toHaveAttribute('aria-pressed','false');
  await expect(rendered.locator('pre')).toContainText('key: value');
  await files.getByRole('tab',{name:'second.js',exact:true}).click();
  await expect(wrap).toHaveAttribute('aria-pressed','true');
  await expect(rendered.locator('pre')).toContainText('console.log("Hello")');
});
test('slash stays literal and inline blocks use the native menu',async({page})=>{
  await edit(page);
  const editor = page.locator('[data-tinymce-mount]');
  await setHtml(page,'<p></p>');
  await editor.locator('p').click();
  await page.keyboard.type('/spoiler');
  await expect(editor.locator('p')).toHaveText('/spoiler');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const {widget} = await insertBlock(page,'Spoiler en línea');
  await expect(widget).toBeVisible();
  await expect(editor.locator('p').first()).toHaveText('/spoiler');
});

test('Markdown shortcuts format headings and dividers while typing', async ({ page }) => {
  await edit(page);
  await setHtml(page, '<p></p>');
  const content = page.locator('[data-tinymce-mount]');
  await content.locator('p').click();
  await page.keyboard.type('##');
  await page.keyboard.press('Space');
  await page.keyboard.type('Heading from Markdown');
  await expect(content.locator('h2')).toHaveText('Heading from Markdown');
  await setHtml(page, '<h2>Heading from Markdown</h2><p></p>');
  await content.locator('p').click();
  await page.keyboard.type('---');
  await expect(content.locator('p')).toHaveText('---');
  await page.keyboard.press('Space');
  await expect(content.locator('hr')).toHaveCount(1);
});
test('integrated page settings retain preview state and leaving a page disposes the old editor',async({page})=>{
  await edit(page);await setHtml(page,'<h2>Draft heading</h2><p>Draft text</p>');await preview(page);
  await expect(page.locator('.wiki-editor-tabs')).toHaveCount(0);await expect(page.getByRole('heading', { name: 'Page settings', includeHidden: true })).toBeAttached();
  await expect(page.locator('.wiki-editor-preview')).toBeVisible();await page.getByRole('dialog', { name: 'Preview' }).getByRole('button', { name: 'Close' }).click();await expect(page.locator('[data-tinymce-mount]')).toBeVisible();
  await expect(page.locator('[data-tinymce-mount]')).toContainText('Draft text');
  const save=page.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith('/api/admin/pages/home'));
  await publish(page);
  expect((await save).ok()).toBe(true);
  await expect(page.getByText('Published',{exact:true})).toBeVisible();
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Pages', exact: true }).click();
  await expect(page.locator('[data-tinymce-mount]')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>(window as any).tinymce.get().length)).toBe(0);
});
