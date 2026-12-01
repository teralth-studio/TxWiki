import {clickEditorTool,closeEditorToolbarOverflow} from '../helpers/editor-tools';
import {test,expect}from'@playwright/test';
import fs from'node:fs/promises';
import{startWikiEditorServer,fixturePage}from'../helpers/wiki-editor-server';
let fixture:any;
test.beforeAll(async()=>{fixture=await startWikiEditorServer();});test.afterAll(async()=>fixture.close());
test.beforeEach(async({page})=>{await page.addInitScript(()=>{document.cookie='teralth_cookie_consent=accepted; path=/';(window as any).__copies=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>(window as any).__copies.push(value)},configurable:true});});});
const code=(name='sample.yaml',language='yaml',text='name: example\nactive: true')=>'<div class="wiki-code-group"><div class="wiki-code-file" data-filename="'+name+'" data-language="'+language+'" data-collapsed="auto" data-wrap="auto" data-line-numbers="true" data-highlight="2"><p class="wiki-code-label">'+name+'</p><pre><code class="language-'+language+'">'+text+'</code></pre></div></div>';
async function edit(page){await page.goto(fixture.origin+'/admin/pages/edit/1?space=main');await expect(page.locator('#savePage')).toBeEnabled();}
async function setHtml(page,html){await page.evaluate(html=>{const editor=(window as any).tinymce.get('editContent');editor.setContent(html);editor.dispatch('change');},html);}
async function preview(page){await page.locator('#pageLevelTabs').getByRole('tab',{name:'View',exact:true}).click();await expect(page.locator('.wiki-editor-preview')).toBeVisible();return page.locator('.wiki-editor-preview');}
for(const theme of['dark','light'])for(const width of[390,1440])test(`nested mandatory blocks render and round-trip at ${width} ${theme}`,async({page})=>{
  await page.setViewportSize({width,height:900});await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);await edit(page);
  const html='<h1>🌍 Café guide</h1><div class="hint wiki-callout custom" data-callout="custom" data-color="#ffffff" data-icon="fa-lightbulb"><div class="wiki-callout-heading"><strong class="wiki-callout-title">A custom callout</strong></div><div class="hint-body"><blockquote><details class="wiki-spoiler" data-open="true" open><summary>Nested details</summary><div class="spoiler-body"><h2>✨ Nested heading</h2>'+code()+'<table><tr><th colspan="2">Header</th></tr><tr><td>One</td><td>Two</td></tr></table></div></details></blockquote></div></div><h2>✨ Nested heading</h2><details class="wiki-api" data-method="POST" data-path="/api/items/{id}" data-base-url="https://example.com" data-open="true" open><summary><span class="wiki-api-method">POST</span><code class="wiki-api-path">/api/items/{id}</code><strong class="wiki-api-title">Create item</strong></summary><div class="wiki-api-body"><h3>Request body</h3><p>Describe the request.</p>'+code('request.json','json','{&quot;active&quot;:true}')+'</div></details><div class="wiki-card-grid" data-columns="3"><a class="external-link-card wiki-linkcard" href="https://example.com" target="_blank" rel="noopener noreferrer"><span><strong>External resource</strong><small>Description</small></span></a><a class="external-link-card wiki-linkcard" href="/home"><span><strong>Internal page</strong></span></a></div>';
  await setHtml(page,html);
  await expect(page.locator('#pageEditorOutlineLinks')).toContainText('✨ Nested heading');
  const ids=await page.locator('#editContent h1,#editContent h2,#editContent h3').evaluateAll(nodes=>nodes.map(node=>node.id));expect(new Set(ids).size).toBe(ids.length);expect(ids[0]).toBe('wiki-h-cafe-guide');
  const originalEditor=await page.evaluate(()=>(window as any).tinymce.get('editContent').id);
  const frame=await preview(page);
  await expect(frame.locator('.wiki-callout')).toBeVisible();await expect(frame.locator('.wiki-spoiler')).toHaveAttribute('open','');await expect(frame.locator('.wiki-api')).toContainText('POST');
  await expect(frame.locator('.wiki-code-heading')).toHaveCount(2);await expect(frame.locator('.wiki-code-marker.is-highlighted').first()).toBeVisible();
  const color=await frame.locator('.wiki-callout').evaluate(node=>getComputedStyle(node).getPropertyValue('--wiki-callout-color'));expect(color.trim()).not.toBe('');
  await frame.getByRole('button',{name:'Copy URL',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__copies.at(-1))).toBe('https://example.com/api/items/{id}');
  const grid=await frame.locator('.wiki-card-grid').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length);expect(grid).toBe(width===390?1:3);
  await expect(frame.locator('blockquote')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await page.locator('.wiki-editor-preview').screenshot({path:test.info().outputPath('mandatory-preview.png')});
  await page.locator('#themeToggle').click();await expect(frame.locator('body')).toHaveClass(theme==='dark'?/light/:/^(?!.*light)/);
  await page.locator('#pageLevelTabs').getByRole('tab',{name:'Edit',exact:true}).click();expect(await page.evaluate(()=>(window as any).tinymce.get('editContent').id)).toBe(originalEditor);
  const request=page.waitForRequest(req=>req.method()==='PUT');await page.locator('#savePage').click();const stored=(await request).postDataJSON().content.en;
  expect(stored).toContain('data-callout="custom"');expect(stored).toContain('data-filename="sample.yaml"');expect(stored).toContain('data-method="POST"');expect(stored).toContain('colspan="2"');expect(stored).not.toMatch(/data-mce-|data-wiki-ui|wiki-code-tabs|wiki-code-heading/);
  await page.route('**/api/admin/pages/home',route=>route.fulfill({json:{page:{...fixturePage,content:{en:stored}}}}));await page.reload();await expect(page.locator('#savePage')).toBeEnabled();expect(await page.locator('#editContent h1,#editContent h2,#editContent h3').evaluateAll(nodes=>nodes.map(node=>node.id))).toEqual(ids);
  await page.screenshot({path:test.info().outputPath('mandatory-blocks.png')});
});
test('code tabs copy and download complete diff text while collapsed, with safe file names',async({page})=>{
  await edit(page);const source=Array.from({length:40},(_,i)=>(i%2?'-':'+')+'line '+i).join('\n');const first=code('change.diff','diff',source),second=code('main.js','javascript','console.log(&quot;Hello&quot;)');await setHtml(page,first.replace('</div></div>','</div>'+second.replace('<div class="wiki-code-group">','')));
  const frame=await preview(page);await expect(frame.locator('.wiki-code-tabs [role="tab"]')).toHaveCount(2);await expect(frame.locator('.wiki-code-file').first()).toHaveClass(/wiki-code-collapsed/);
  await frame.getByRole('button',{name:'Copy',exact:true}).first().click();const expected=source.split('\n').map(line=>line.slice(1)).join('\n');await expect.poll(()=>page.evaluate(()=>(window as any).__copies.at(-1))).toBe(expected);
  const downloadPromise=page.waitForEvent('download');await frame.getByRole('button',{name:'Download',exact:true}).first().click();const download=await downloadPromise;expect(download.suggestedFilename()).toBe('change.diff');expect(await fs.readFile((await download.path())!,'utf8')).toBe(expected);
  await frame.getByRole('button',{name:'Show more',exact:true}).click();await expect(frame.locator('.wiki-code-file').first()).not.toHaveClass(/wiki-code-collapsed/);
  await frame.getByRole('tab',{name:'main.js',exact:true}).click();await expect(frame.locator('.wiki-code-file').nth(1)).toBeVisible();await expect(frame.locator('.wiki-code-file').first()).toBeHidden();
});
test('native callout, spoiler and link-card dialogs edit content and cancel reliably',async({page})=>{
  await edit(page);await clickEditorTool(page,'Custom callout');const dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Custom title');await dialog.getByRole('textbox',{name:'Search icons',exact:true}).fill('light');await dialog.getByRole('combobox',{name:'Icon',exact:true}).selectOption('lightbulb');await dialog.getByRole('button',{name:'Save',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.locator('#editContent [data-callout="custom"]')).toContainText('Custom title');
  await clickEditorTool(page,"Spoiler");await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Details');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);
  await page.getByRole('button',{name:'Link card',exact:true}).click();await dialog.getByRole('textbox',{name:'Title',exact:true}).fill('Resource');await dialog.getByRole('textbox',{name:'URL',exact:true}).fill('https://example.com');await dialog.getByRole('button',{name:'Save',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.locator('#editContent .external-link-card')).toHaveAttribute('rel','noopener noreferrer');
});
test('preset callouts insert immediately; only Custom callout opens its editor',async({page})=>{
  await edit(page);
  for(const [type,label] of [['success','Success'],['info','Info'],['warning','Warning'],['error','Error']]){
    await clickEditorTool(page,label);
    await expect(page.locator('.tox-dialog')).toHaveCount(0);
    await expect(page.locator(`#editContent .hint.${type}`)).toHaveCount(1);
  }
  await clickEditorTool(page,'Custom callout');
  await expect(page.locator('.tox-dialog')).toBeVisible();
  await page.locator('.tox-dialog').getByRole('button',{name:'Cancel',exact:true}).click();
});
test('Insert dropdown omits blocks already available on the main toolbar',async({page})=>{
  await edit(page);
  const reveal=page.getByRole('button',{name:'Reveal or hide additional toolbar items',exact:true});
  if(await reveal.isVisible())await reveal.click();
  const promoted=['Success','Info','Warning','Error','Custom callout','Spoiler','Link card','Card grid','Page embed','Diagram','Columns','FAQ','Attachment','Code files','API endpoint','Math formula'];
  for(const name of promoted)
    await expect(page.getByRole('button',{name,exact:true})).toBeVisible();
  for(const name of ['Card grid','Diagram','Columns'])
    await expect(page.getByRole('button',{name,exact:true}).locator('svg')).toHaveCount(1);

  await clickEditorTool(page,'Insert');
  const menu=page.getByRole('menu');
  for(const name of promoted)
    await expect(menu.getByRole('menuitem',{name,exact:true})).toHaveCount(0);
  for(const name of ['File tree','Import OpenAPI','Image hotspots'])
    await expect(menu.getByRole('menuitem',{name,exact:true})).toBeVisible();
  await expect(menu.getByRole('menuitem',{name:'Keyboard key',exact:true}).locator('svg')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await page.locator('.tox-menubar .tox-mbtn').filter({hasText:'Insert'}).click();
  const nativeInsertMenu=page.getByRole('menu');
  for(const name of ['Special character','Emojis'])
    await expect(nativeInsertMenu.getByRole('menuitem',{name,exact:true})).toHaveCount(0);
  await page.getByRole('menuitem',{name:'Wiki blocks',exact:true}).hover();
  const blocksMenu=page.getByRole('menu').last();
  for(const name of promoted)
    await expect(blocksMenu.getByRole('menuitem',{name,exact:true})).toHaveCount(0);
  for(const name of ['File tree','Import OpenAPI','Image hotspots'])
    await expect(blocksMenu.getByRole('menuitem',{name,exact:true})).toBeVisible();
});
for(const theme of ['dark','light'])test(`image upload dialog uses ${theme} theme surfaces`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  await clickEditorTool(page,'Insert/edit image');
  const dialog=page.locator('.tox-dialog');
  await dialog.getByRole('tab',{name:'Upload',exact:true}).click();
  const dropzone=dialog.locator('.tox-dropzone');
  await expect(dropzone).toBeVisible();
  const colors=await dropzone.evaluate(node=>{
    const probe=document.createElement('span');
    probe.style.backgroundColor='color-mix(in srgb, var(--panel) 88%, var(--line))';
    document.body.append(probe);
    const surface=getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor='var(--panel)';
    const panel=getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor='var(--line)';
    const line=getComputedStyle(probe).backgroundColor;
    probe.style.color='var(--muted)';
    const muted=getComputedStyle(probe).color;
    probe.remove();
    return{
      background:getComputedStyle(node).backgroundColor,
      border:getComputedStyle(node).borderTopColor,
      text:getComputedStyle(node.querySelector('p')).color,
      buttonBackground:getComputedStyle(node.querySelector('.tox-button')).backgroundColor,
      surface,panel,line,muted,
    };
  });
  expect(colors.background).toBe(colors.surface);
  expect(colors.border).toBe(colors.line);
  expect(colors.text).toBe(colors.muted);
  expect(colors.buttonBackground).toBe(colors.panel);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});
for(const theme of ['dark','light'])test(`block format previews follow ${theme} theme and fit their text`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  const reveal=page.getByRole('button',{name:'Reveal or hide additional toolbar items',exact:true});
  if(await reveal.isVisible())await reveal.click();
  const selector=page.locator('.tox-tbtn--select[aria-label="Block Paragraph"]');
  await selector.click();
  const previews=await page.locator('.tox-collection--list .tox-collection__item').evaluateAll(items=>items.flatMap(item=>{
    const preview=item.querySelector('.tox-collection__item-label > :is(p,h1,h2,h3,h4,h5,h6,pre)');
    if(!preview)return[];
    const label=item.querySelector('.tox-collection__item-label');
    return[{text:preview.textContent,background:getComputedStyle(preview).backgroundColor,color:getComputedStyle(preview).color,itemHeight:item.getBoundingClientRect().height,labelHeight:label.getBoundingClientRect().height,textHeight:preview.getBoundingClientRect().height}];
  }));
  const expectedTextColor=await page.evaluate(()=>getComputedStyle(document.body).color);
  expect(previews.length).toBeGreaterThan(0);
  for(const preview of previews){
    expect(preview.background).toBe('rgba(0, 0, 0, 0)');
    expect(preview.color).toBe(expectedTextColor);
    expect(preview.labelHeight).toBeGreaterThanOrEqual(preview.textHeight);
    expect(preview.itemHeight).toBeGreaterThanOrEqual(preview.labelHeight);
  }
});
for(const theme of ['dark','light'])test(`inline code is readable in ${theme} admin editor`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  await setHtml(page,'<p>Set <code>HEIGHT=1</code> to configure the block.</p>');
  const code=page.locator('#editContent code');
  const styles=await code.evaluate(node=>{
    const probe=document.createElement('span');
    document.body.append(probe);
    probe.style.backgroundColor='var(--panel-raised)';
    const background=getComputedStyle(probe).backgroundColor;
    probe.style.backgroundColor='var(--line)';
    const border=getComputedStyle(probe).backgroundColor;
    probe.style.color='var(--text)';
    const color=getComputedStyle(probe).color;
    probe.remove();
    return{background:getComputedStyle(node).backgroundColor,border:getComputedStyle(node).borderTopColor,color:getComputedStyle(node).color,fontFamily:getComputedStyle(node).fontFamily,expectedBackground:background,expectedBorder:border,expectedColor:color};
  });
  expect(styles.background).toBe(styles.expectedBackground);
  expect(styles.border).toBe(styles.expectedBorder);
  expect(styles.color).toBe(styles.expectedColor);
  expect(styles.fontFamily).toContain('ui-monospace');
});
test('Enter twice exits structured blocks while Shift+Enter stays inside',async({page})=>{
  await edit(page);
  const blocks=[
    {html:'<div class="hint wiki-callout info" data-callout="info"><div class="hint-body"><p>Inside</p></div></div>',editable:'#editContent .hint-body p',wrapper:'#editContent .hint',shift:true},
    {html:'<blockquote><p>Inside</p></blockquote>',editable:'#editContent blockquote p',wrapper:'#editContent blockquote'},
    {html:'<pre><code>Inside</code></pre>',editable:'#editContent pre code',wrapper:'#editContent pre'},
    {html:'<table><tbody><tr><td><p>Inside</p></td></tr></tbody></table>',editable:'#editContent td p',wrapper:'#editContent table'},
    {html:'<section class="wiki-columns"><section class="wiki-column"><div class="wiki-item-body"><p>Inside</p></div></section></section>',editable:'#editContent .wiki-column p',wrapper:'#editContent .wiki-columns'},
  ];
  for(const block of blocks){
    await setHtml(page,block.html);
    await page.locator(block.editable).click();
    await page.keyboard.press('End');
    if(block.shift){
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('continued');
      await expect(page.locator('#editContent .hint-body')).toContainText('Insidecontinued');
      await expect(page.locator('#editContent .hint-body br')).toHaveCount(1);
    }
    await page.keyboard.press('Enter');
    await expect(page.locator(block.wrapper)).toBeVisible();
    await expect(page.locator('#editContent > p')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Outside');
    await expect(page.locator('#editContent > p').last()).toHaveText('Outside');
    await expect(page.locator(block.wrapper)).not.toContainText('Outside');
  }
});
for(const theme of ['dark','light'])test(`callout info color matches between editor and public preview in ${theme}`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  await setHtml(page,'<div class="hint wiki-callout info" data-callout="info"><div class="wiki-callout-heading"><i class="hint-icon fa-solid fa-circle-info" aria-hidden="true"></i><strong class="wiki-callout-title">Info</strong></div><div class="hint-body"><p>Details</p></div></div>');
  const editorCallout=page.locator('#editContent .hint.info');
  const expectedColors={background:theme==='light'?'rgb(232, 242, 255)':'rgb(23, 47, 87)',color:theme==='light'?'rgb(23, 52, 95)':'rgb(234, 242, 255)'};
  await expect.poll(()=>editorCallout.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}))).toEqual(expectedColors);
  const editorColors=await editorCallout.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}));
  const frame=await preview(page);
  await expect.poll(()=>frame.locator('.hint.info').evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}))).toEqual(expectedColors);
  const previewColors=await frame.locator('.hint.info').evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}));
  expect(editorColors).toEqual(expectedColors);
  expect(previewColors).toEqual(expectedColors);
});
for(const theme of ['dark','light'])test(`character and emoji dialogs follow the ${theme} theme`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  for(const tool of ['Special character','Emojis']){
    await clickEditorTool(page,tool);
    const dialog=page.locator('.tox-dialog');
    await expect(dialog).toBeVisible();
    const navItem=dialog.locator('.tox-tab').first();
    await expect(navItem).toBeVisible();
    const textColor=await navItem.evaluate(node=>getComputedStyle(node).color);
    const expectedColor=await page.locator('body').evaluate(node=>getComputedStyle(node).color);
    expect(textColor).toBe(expectedColor);
    await dialog.getByRole('button',{name:'Close',exact:true}).last().click();
    await expect(dialog).toHaveCount(0);
  }
});
for(const theme of ['dark','light'])test(`callout type selector follows the ${theme} theme`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  await clickEditorTool(page,'Info');
  await closeEditorToolbarOverflow(page);const heading=page.locator('#editContent .wiki-callout-heading');await heading.evaluate(element=>element.scrollIntoView({block:'center'}));await heading.dblclick();
  const dialog=page.locator('.tox-dialog');
  await expect(dialog).toBeVisible();
  const typeSelector=dialog.locator('.tox-form__group').first().locator('select,button,[role="combobox"]');
  const selectorColors=await typeSelector.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}));
  const expectedColors=await page.evaluate(()=>{
    const probe=document.createElement('span');
    probe.style.backgroundColor='var(--bg)';
    document.body.append(probe);
    const colors={background:getComputedStyle(probe).backgroundColor,color:getComputedStyle(document.body).color};
    probe.remove();
    return colors;
  });
  expect(selectorColors).toEqual(expectedColors);
});
for(const theme of ['dark','light'])test(`TinyMCE menu titles use a subtle ${theme} focus state`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  const viewMenu=page.locator('.wiki-tinymce-toolbar .tox-mbtn').filter({hasText:'View'});
  await viewMenu.focus();
  const colors=await viewMenu.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color,shadow:getComputedStyle(node).boxShadow}));
  const textColor=await page.locator('body').evaluate(node=>getComputedStyle(node).color);
  expect(colors.background).not.toBe('rgb(255, 255, 255)');
  expect(colors.color).toBe(textColor);
  expect(colors.shadow).toBe('none');
});
for(const theme of ['dark','light'])test(`selected character categories use an underline in ${theme} mode`,async({page})=>{
  await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
  await edit(page);
  await clickEditorTool(page,'Special character');
  const dialog=page.locator('.tox-dialog');
  const category=dialog.locator('.tox-tab').filter({hasText:'Mathematical'});
  await category.click();
  const styles=await category.evaluate(node=>({background:getComputedStyle(node).backgroundColor,decoration:getComputedStyle(node).textDecorationLine}));
  expect(styles.background).toBe('rgba(0, 0, 0, 0)');
  expect(styles.decoration).toContain('underline');
});
test('OpenAPI JSON and YAML import previews selected endpoints without resolving references',async({page})=>{
  await edit(page);await clickEditorTool(page,'Insert');await page.getByRole('menuitem',{name:'Import OpenAPI',exact:true}).click();const dialog=page.locator('.tox-dialog');await dialog.getByRole('textbox',{name:'JSON or YAML',exact:true}).fill('openapi: 3.0.3\npaths:\n  /items:\n    get:\n      tags: [Items]\n      summary: List items\n      responses:\n        "200":\n          description: Success\n    post:\n      tags: [Items]\n      summary: Create item\n');await dialog.getByRole('button',{name:'Continue',exact:true}).click();await expect(dialog).toContainText('Select endpoints');await dialog.getByText('POST /items — Create item',{exact:true}).click();await expect(dialog.getByRole('checkbox',{name:'POST /items — Create item',exact:true})).not.toBeChecked();await dialog.getByRole('button',{name:'Import',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.locator('#editContent .wiki-api')).toHaveCount(1);await expect(page.locator('#editContent .wiki-api')).toHaveAttribute('data-method','GET');
  const parsed=await page.evaluate(()=>(window as any).tinymce.get('editContent').wikiParseOpenApi('{"swagger":"2.0","paths":{"/legacy":{"get":{"summary":"Legacy"}}}}'));expect(parsed[0].path).toBe('/legacy');
});
test('native code-file dialog adds files and keeps per-file options',async({page})=>{
  await edit(page);await clickEditorTool(page,"Code files");const dialog=page.locator('.tox-dialog');
  await dialog.getByRole('textbox',{name:'File name',exact:true}).fill('../../first.yaml');await dialog.getByRole('combobox',{name:'Language',exact:true}).selectOption('yaml');await dialog.getByRole('textbox',{name:'Code',exact:true}).fill('key: value');
  await dialog.getByRole('button',{name:'Add file',exact:true}).click();await dialog.getByRole('textbox',{name:'File name',exact:true}).fill('second.js');await dialog.getByRole('combobox',{name:'Language',exact:true}).selectOption('javascript');await dialog.getByRole('textbox',{name:'Code',exact:true}).fill('console.log("Hello")');await dialog.getByRole('combobox',{name:'Line wrapping',exact:true}).selectOption('true');await dialog.getByRole('button',{name:'Save',exact:true}).click();await expect(dialog).toHaveCount(0);
  await expect(page.locator('#editContent .wiki-code-file')).toHaveCount(2);await expect(page.locator('#editContent .wiki-code-file').first()).toHaveAttribute('data-filename','first.yaml');await expect(page.locator('#editContent .wiki-code-file').nth(1)).toHaveAttribute('data-wrap','true');
});
test('slash menu inserts native blocks with keyboard navigation',async({page})=>{
  await edit(page);await setHtml(page,'<p></p>');await page.locator('#editContent').click();await page.keyboard.type('/spoiler');
  const spoiler=page.getByRole('menuitem',{name:'Spoiler',exact:true});
  await expect(spoiler).toBeVisible();
  await expect(page.getByRole('menuitem',{name:'Success',exact:true})).toHaveCount(0);
  await expect(page.getByRole('menuitem',{name:'Image hotspots',exact:true})).toHaveCount(0);
  await page.keyboard.press('Enter');
  const dialog=page.locator('.tox-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Spoiler');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(dialog).toHaveCount(0);
});
test('integrated page settings retain preview state and leaving a page disposes the old editor',async({page})=>{
  await edit(page);await setHtml(page,'<h2>Draft heading</h2><p>Draft text</p>');await preview(page);
  await page.locator('#pageLevelTabs').getByRole('tab',{name:'Edit',exact:true}).click();await expect(page.locator('.wiki-editor-preview')).toBeHidden();await expect(page.locator('.wiki-editor-tabs')).toBeHidden();await expect(page.locator('#pageEditorSettingsPanel')).toBeVisible();
  await page.getByRole('tab',{name:'View',exact:true}).click();await expect(page.locator('.wiki-editor-preview')).toBeVisible();await expect(page.locator('#editContent')).toBeHidden();
  await page.locator('#pageLevelTabs').getByRole('tab',{name:'Edit',exact:true}).click();await expect(page.locator('#editContent')).toContainText('Draft text');
  await page.locator('#savePage').click();await expect(page.locator('.Toastify__toast')).toContainText('Page saved');await page.locator('#adminNavigation [data-tab=pages]').click();await expect(page.locator('#pageEditor')).toHaveCount(0);expect(await page.evaluate(()=>(window as any).tinymce.get('editContent'))).toBeNull();await expect(page.locator('.topbar')).toBeVisible();
});
