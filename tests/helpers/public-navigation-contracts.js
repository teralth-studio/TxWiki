import {test, expect} from '@playwright/test';
import {startPublicProfileServer} from './public-profile-server.cjs';

export function registerPublicNavigationTests() {
let fixture;
test.beforeAll(async()=>{fixture=await startPublicProfileServer();});
test.afterAll(async()=>{await fixture?.close();});
const categories=[
  {id:1,parent_id:null,is_open:1,names:{en:'Getting started',es:'Primeros pasos'}},
  {id:2,parent_id:null,is_open:1,names:{en:'Documentation',es:'Documentación'}},
  {id:3,parent_id:2,is_open:1,icon:'fa-folder',names:{en:'Pages & navigation',es:'Páginas y navegación'}},
  {id:4,parent_id:3,is_open:1,names:{en:'Advanced configuration and deployment'}},
  {id:5,parent_id:4,is_open:1,names:{en:'VeryLongCategoryNameWithoutBreaksThatMustStayReadable'}},
  {id:6,parent_id:null,is_open:'0',names:{en:'Reference'}},
];
const pages=[
  {id:1,slug:'intro',category_id:1,icon:'fa-file-lines',titles:{en:'Introduction'},content:{en:'<h1>Introduction</h1><p>Existing documentation stays intact.</p><h2>Getting started</h2>'}},
  {id:2,slug:'quick',category_id:1,icon:'none',titles:{en:'Quick start'}},
  {id:3,slug:'deep',category_id:5,titles:{en:'VeryLongPageTitleWithoutAnyWhitespaceThatMustNotOverflow'},content:{en:'<h1>Deep page</h1>'}},
  {id:4,slug:'reference',category_id:6,titles:{en:'Configuration'}},
];
async function open(page,{width=1440,theme='light',slug='',closed=false}={}){
  await page.setViewportSize({width,height:900});
  await page.addInitScript(theme=>{localStorage.setItem('wiki-theme',theme);document.cookie='teralth_cookie_consent=accepted;path=/';},theme);
  await page.route(/\/api\/pages(?:\?.*)?$/,route=>{
    const selected=new URL(route.request().url()).searchParams.get('slug')||'intro';
    return route.fulfill({json:{categories:closed?categories.map(category=>({...category,is_open:0})):categories,pages,page:pages.find(item=>item.slug===selected)||pages[0],homePageSlug:'intro',reactions:[]}});
  });
  await page.goto(fixture.origin+'/'+slug);
  await expect(page.locator('#article h1')).toBeVisible();
  if(width<768)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
}
for(const width of [320,390,768,1024,1440])for(const theme of ['light','dark']){
  test(`real nested public categories fit ${width}px in ${theme}`,async({page})=>{
    await open(page,{width,theme});
    const nav=page.locator('#navTree');
    await expect(nav.getByText('VeryLongCategoryNameWithoutBreaksThatMustStayReadable',{exact:true})).toBeVisible();
    const dimensions=await nav.evaluate(node=>({width:node.clientWidth,scroll:node.scrollWidth,document:document.documentElement.scrollWidth}));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width+1);
    expect(dimensions.document).toBeLessThanOrEqual(width);
    await expect(nav.locator('a[aria-current="page"]')).toHaveText('Introduction');
    await expect(nav.getByRole('link',{name:'Quick start',exact:true}).locator('.nav-icon')).toHaveCount(0);
    await expect(nav.locator('[data-category-id="3"] > summary i')).toHaveClass('fa-solid fa-folder');
    expect(await nav.locator('[data-category-id="3"] > summary').evaluate(node=>getComputedStyle(node).textTransform)).toBe('none');
    expect(await nav.locator('[data-category-id="1"] > summary').evaluate(node=>getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await expect(nav.locator('[data-category-id="6"]')).not.toHaveAttribute('open','');
    if(width<768)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    const buttons=await page.locator('.header-actions > button:visible').evaluateAll(nodes=>nodes.map(node=>{const rect=node.getBoundingClientRect();return{left:rect.left,right:rect.right};}));
    for(let index=1;index<buttons.length;index++)expect(buttons[index].left).toBeGreaterThanOrEqual(buttons[index-1].right-1);
    await expect(page.locator('#accountLink')).toHaveText('Sign in');
    const label=await page.locator('#accountLink').evaluate(node=>({client:node.clientWidth,scroll:node.scrollWidth}));
    expect(label.scroll).toBeLessThanOrEqual(label.client+1);
  });
}
test('categories support keyboard collapse and open the active deep page',async({page})=>{
  await open(page,{slug:'deep',closed:true});
  await expect(page.locator('#article h1')).toHaveText('Deep page');
  const category=page.locator('[data-category-id="3"]'),summary=category.locator(':scope > summary');
  await expect(category).toHaveAttribute('open','');
  await summary.focus();await page.keyboard.press('Enter');
  await expect(category).not.toHaveAttribute('open','');
  await page.locator('#themeToggle').click();
  await expect(category).not.toHaveAttribute('open','');
  await summary.focus();await page.keyboard.press('Enter');
  await expect(category.getByRole('link',{name:'VeryLongPageTitleWithoutAnyWhitespaceThatMustNotOverflow'})).toBeVisible();
});
test('space picker stays anchored, closes with Escape and uses actual space links',async({page})=>{
  await open(page);
  const trigger=page.locator('#spaceDropdownButton');
  await trigger.click();
  const menu=page.locator('#spaceDropdownMenu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveAttribute('href','/');
  const box=await menu.boundingBox(),anchor=await trigger.boundingBox();
  expect(Math.abs(box.x-anchor.x)).toBeLessThan(2);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);await expect(trigger).toBeFocused();
});
test('category labels remain translated text and cannot inject page markup',async({page})=>{
  await open(page);
  await page.locator('#languageButton').click();
  await page.locator('#languageMenu [data-lang="es"]').click();
  await expect(page.locator('[data-category-id="3"] > summary')).toHaveText('Páginas y navegación');
  const hostile='<img src=x onerror="window.categoryInjected=true">';
  await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{categories:[{id:1,names:{en:hostile,es:hostile},is_open:1}],pages,page:pages[0],homePageSlug:'intro',reactions:[]}}));
  await page.reload();
  await expect(page.locator('#navTree summary')).toHaveText(hostile);
  await expect(page.locator('#navTree summary img')).toHaveCount(0);
  expect(await page.evaluate(()=>window.categoryInjected)).toBeUndefined();
});
}
