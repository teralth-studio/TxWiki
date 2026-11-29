import{test,expect}from'@playwright/test';import{startWikiEditorServer}from'../helpers/wiki-editor-server';
let fixture:any;test.beforeAll(async()=>{fixture=await startWikiEditorServer();});test.afterAll(async()=>fixture.close());
test('OpenAPI rejects prototype keys, remote references, aliases and oversized documents without network access',async({page})=>{
  await page.goto(fixture.origin+'/admin/pages/edit/1?space=main');await expect(page.locator('#savePage')).toBeEnabled();
  const requests:string[]=[];page.on('request',request=>{if(new URL(request.url()).origin!==fixture.origin)requests.push(request.url());});
  const payloads=[
    '{"openapi":"3.0.0","paths":{},"__proto__":{"polluted":true}}',
    '{"openapi":"3.0.0","paths":{},"constructor":{"prototype":{"polluted":true}}}',
    '{"openapi":"3.0.0","paths":{},"components":{"schemas":{"Item":{"$ref":"https://evil.invalid/schema"}}}}',
    'openapi: 3.0.0\na: &a [one, two]\nb: [*a, *a]\npaths: {}',
    'a'.repeat(1024*1024+1),
  ];
  for(const text of payloads){const rejected=await page.evaluate(async text=>{try{await(window as any).tinymce.get('editContent').wikiParseOpenApi(text);return false;}catch{return true;}},text);expect(rejected).toBe(true);}
  expect(requests).toEqual([]);expect(await page.evaluate(()=>(Object.prototype as any).polluted)).toBeUndefined();await expect(page.locator('#savePage')).toBeEnabled();
});
test('active HTML and injected block attributes remain inert after server preview sanitation',async({page})=>{
  await page.goto(fixture.origin+'/admin/pages/edit/1?space=main');await expect(page.locator('#savePage')).toBeEnabled();
  const html='<div class="wiki-callout custom" data-callout="custom" data-color="red; background:url(https://evil.invalid)"><div class="hint-body"><details ontoggle="window.__xss=1"><summary>Summary</summary><img src="x" onerror="window.__xss=1"><svg onload="window.__xss=1"><foreignObject><script>window.__xss=1</script></foreignObject></svg><iframe srcdoc="<script>parent.__xss=1</script>" src="https://evil.invalid"></iframe><a href="javascript:window.__xss=1">Link</a></details></div></div>';
  const response=await page.request.post(fixture.origin+'/api/admin/pages/preview',{data:{html}});expect(response.ok()).toBe(true);const clean=(await response.json()).html;expect(clean).not.toMatch(/onerror|ontoggle|onload|javascript:|srcdoc|<script|<svg|data-color=/);
  await page.evaluate(html=>{const editor=(window as any).tinymce.get('editContent');editor.setContent(html);editor.dispatch('change');},clean);
  await page.locator('#pageLevelTabs').getByRole('tab',{name:'View',exact:true}).click();const frame=page.locator('.wiki-editor-preview');await expect(frame.locator('article')).toContainText('Summary');
  expect(await frame.locator('body').evaluate(()=>(window as any).__xss)).toBeUndefined();expect(await page.evaluate(()=>(window as any).__xss)).toBeUndefined();
});
