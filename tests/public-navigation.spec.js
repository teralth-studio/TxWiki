import {test, expect} from '@playwright/test';
import {startPublicProfileServer} from './helpers/public-profile-server.cjs';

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
  await expect(page.getByRole('article')).toBeVisible();
  if (width < 1024) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
}
const navigation = page => page.getByRole('navigation', { name: 'Pages in this space' });
for (const width of [320, 390, 768, 1024, 1440]) for (const theme of ['light', 'dark']) {
  test(`nested public categories fit ${width}px in ${theme}`, async ({ page }) => {
    await open(page, { width, theme });
    const nav = navigation(page);
    await expect(nav.getByText('VeryLongCategoryNameWithoutBreaksThatMustStayReadable', { exact: true })).toBeVisible();
    const dimensions = await nav.evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth, document: document.documentElement.scrollWidth }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width + 1);
    expect(dimensions.document).toBeLessThanOrEqual(width);
    await expect(nav.locator('a[aria-current="page"]')).toHaveText('Introduction');
    await expect(nav.getByRole('link', { name: 'Quick start', exact: true }).locator('svg')).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Pages & navigation', exact: true }).locator('svg')).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Reference', exact: true })).toHaveAttribute('aria-expanded', 'false');
    if (width < 1024) await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  });
}
test('categories support keyboard collapse and open the active deep page', async ({ page }) => {
  await open(page, { slug: 'deep', closed: true });
  await expect(page.getByRole('article')).toContainText('Deep page');
  const category = navigation(page).getByRole('button', { name: 'Pages & navigation', exact: true });
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await category.focus(); await page.keyboard.press('Enter');
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: /Switch to .* theme/ }).click();
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await category.focus(); await page.keyboard.press('Enter');
  await expect(navigation(page).getByRole('link', { name: 'VeryLongPageTitleWithoutAnyWhitespaceThatMustNotOverflow' })).toBeVisible();
});
test('space picker stays anchored, closes with Escape and uses actual space links', async ({ page }) => {
  await open(page);
  const trigger = page.getByRole('button', { name: /Switch space:/ });
  const anchor = await trigger.boundingBox();
  await trigger.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Docs/ })).toHaveAttribute('href', '/');
  const box = await menu.boundingBox();
  expect(Math.abs(box.x - anchor.x)).toBeLessThan(2);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
test('category labels remain translated text', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Language:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Español' }).click();
  await expect(page.getByRole('button', { name: 'Páginas y navegación', exact: true })).toBeVisible();
  const label = '<em>Documentation</em>';
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: {
    categories: [{ id: 1, names: { en: label, es: label }, is_open: 1 }],
    pages, page: pages[0], homePageSlug: 'intro', reactions: [],
  } }));
  await page.reload();
  await expect(page.getByText(label, { exact: true })).toBeVisible();
});
