import {test, expect} from '@playwright/test';
import {startPublicProfileServer} from './helpers/public-profile-server.cjs';

let fixture;
test.beforeAll(async()=>{fixture=await startPublicProfileServer();});
test.afterAll(async()=>{await fixture?.close();});
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{
    if (!localStorage.getItem('txwiki.lang')) localStorage.setItem('txwiki.lang','en');
    document.cookie='teralth_cookie_consent=accepted;path=/';
  });
});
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
  await page.addInitScript(theme=>{localStorage.setItem('txwiki.theme',theme);document.cookie='teralth_cookie_consent=accepted;path=/';},theme);
  await page.route(/\/api\/pages(?:\?.*)?$/,route=>{
    const selected=new URL(route.request().url()).searchParams.get('slug')||'intro';
    return route.fulfill({json:{categories:closed?categories.map(category=>({...category,is_open:0})):categories,pages,page:pages.find(item=>item.slug===selected)||pages[0],homePageSlug:'intro',reactions:[]}});
  });
  await page.goto(fixture.origin+'/'+slug);
  await expect(page.getByRole('article')).toBeVisible();
  if (width < 1024) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
}
const navigation = page => page.getByRole('navigation', { name: 'Pages in this space' });

test('old section links still lead to a heading after its anchor is renamed', async ({ page }) => {
  const article = { ...pages[0], content: { en: `
    <p><a href="#wiki-h-installation">Read the setup guide</a></p>
    ${'<p>Documentation between the link and the destination.</p>'.repeat(45)}
    <h2 id="wiki-h-setup-guide" data-heading-anchor="true" data-anchor-aliases="wiki-h-installation">Setup guide</h2>` } };
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: {
    categories, pages, page: article, homePageSlug: article.slug,
  } }));
  await page.goto(fixture.origin);
  await page.getByRole('link', { name: 'Read the setup guide' }).click();
  await expect(page).toHaveURL(/#wiki-h-installation$/);
  await expect(page.locator('#wiki-h-setup-guide')).toBeFocused();
  await expect(page.locator('#wiki-h-setup-guide')).toBeInViewport();
  await page.reload();
  await expect(page.locator('#wiki-h-setup-guide')).toBeInViewport();
});

test('published search fields open wiki search and drawings render', async ({ page }) => {
  const article = { ...pages[0], content: { en: `
    <p><span class="wiki-inline-search" data-wiki-search="true">Find a guide</span></p>
    <figure class="wiki-drawing" data-drawing='{"width":320,"height":160,"shapes":[{"type":"arrow","x":3,"y":3,"toX":70,"toY":80}]}'>
      <figcaption>Workflow drawing</figcaption>
    </figure>` } };
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: {
    categories, pages, page: article, homePageSlug: article.slug,
  } }));
  await page.route('**/api/search?*', route => route.fulfill({ json: {
    results: [{ slug: 'quick', title: 'Quick start', excerpt: 'Getting started' }], tags: [],
  } }));
  await page.goto(fixture.origin);
  await expect(page.getByRole('img', { name: 'Workflow drawing' })).toBeVisible();
  await expect(page.locator('figure.wiki-drawing svg path')).toHaveCount(1);
  await expect(page.getByText('Workflow drawing')).toBeVisible();
  await page.getByRole('button', { name: /Find a guide/ }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Search the documentation' });
  await dialog.getByRole('combobox').fill('quick');
  await expect(dialog.getByText('Quick start')).toBeVisible();
});

test('published reusable content reads the selected space and links to its source', async ({ page }) => {
  const article = { ...pages[0], content: { en:
    '<aside class="wiki-page-embed" data-page-id="41" data-embed-space="handbook">Linked page</aside>',
  } };
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: {
    categories, pages, page: article, homePageSlug: article.slug,
  } }));
  await page.route('**/api/page-embed/41?*', route => {
    expect(route.request().headers()['x-wiki-space']).toBe('handbook');
    return route.fulfill({ json: { page: { slug: 'source', title: 'Source page', excerpt: 'Published excerpt.' } } });
  });
  await page.goto(fixture.origin);
  const embed = page.locator('.wiki-page-embed');
  await expect(embed.getByRole('link', { name: /Open page/ })).toHaveAttribute('href', '/handbook/source');
  await expect(embed.getByText('Source page', { exact: true })).toBeVisible();
  await expect(embed).toContainText('Published excerpt.');
});

for (const theme of ['light', 'dark']) {
  test(`published callouts keep their accent and disclosure in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(theme => {
      localStorage.setItem('txwiki.theme', theme);
      document.cookie = 'teralth_cookie_consent=accepted;path=/';
    }, theme);
    const article = {
      ...pages[0],
      content: { en: `
        <div class="hint wiki-callout success" data-callout="success" data-icon="fa-book" data-color="#319c78">
          <div class="wiki-callout-heading"><strong class="wiki-callout-title">Server update</strong></div>
          <div class="hint-body"><p>Java players can use the new textures.</p><p>Bedrock support is still being prepared.</p></div>
        </div>
        <details data-callout="warning"><summary>Maintenance</summary><div class="hint-body">Scheduled for Monday.</div></details>
        <div class="hint error"><p>Service unavailable.</p></div>
        <blockquote>Original quotation.</blockquote>
      ` },
    };
    await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: {
      categories, pages, page: article, homePageSlug: article.slug,
    } }));
    await page.goto(fixture.origin);
    const reader = page.getByRole('article');
    await expect(reader).toBeVisible({ timeout: 15_000 });
    const success = reader.locator('[data-callout="success"]');
    const icon = success.locator('span[aria-hidden="true"] .lucide-book-open');
    await expect(success).toHaveCSS('border-inline-start-width', '4px');
    await expect(success).toHaveCSS('border-inline-start-color', 'rgb(49, 156, 120)');
    await expect(icon).toBeVisible();
    await expect(success.locator('.hint-body p')).toHaveText([
      'Java players can use the new textures.',
      'Bedrock support is still being prepared.',
    ]);

    const warning = reader.locator('[data-callout="warning"]');
    await expect(warning).toHaveCSS('border-inline-start-width', '4px');
    await expect(warning.getByText('Scheduled for Monday.')).toBeHidden();
    await warning.getByText('Maintenance', { exact: true }).click();
    await expect(warning.getByText('Scheduled for Monday.')).toBeVisible();
    await expect(reader.locator('[data-callout="error"] svg')).toBeVisible();
    await expect(reader.locator('blockquote')).not.toHaveClass(/tx-published-callout/);
  });
}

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
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(trail.getByRole('listitem')).toHaveText(['Docs', 'Documentation', 'Pages & navigation',
    'Advanced configuration and deployment', 'VeryLongCategoryNameWithoutBreaksThatMustStayReadable',
    'VeryLongPageTitleWithoutAnyWhitespaceThatMustNotOverflow']);
  await expect(trail.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/');
  await expect(trail.locator('[aria-current="page"]')).toHaveText(pages[2].titles.en);
  const category = navigation(page).getByRole('button', { name: 'Pages & navigation', exact: true });
  await expect(category).toHaveAttribute('aria-expanded', 'true');
  await category.focus(); await page.keyboard.press('Enter');
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: /Switch to .* theme/ }).click();
  await expect(category).toHaveAttribute('aria-expanded', 'false');
  await category.focus(); await page.keyboard.press('Enter');
  await expect(navigation(page).getByRole('link', { name: 'VeryLongPageTitleWithoutAnyWhitespaceThatMustNotOverflow' })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 900 });
  await expect.poll(() => trail.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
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
  await expect(page.getByRole('navigation', { name: 'Páginas del espacio' }).getByText(label, { exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Ruta de navegación' }).getByText(label, { exact: true })).toBeVisible();
});


test('a homepage outside categories shows its workspace and title, with a copyright-only footer', async ({ page }) => {
  const home = { id: 1, slug: 'home', category_id: null, titles: { en: 'Home' }, content: { en: '<p>Welcome.</p>' } };
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Docs' }, { slug: 'handbook', name: 'Handbook' }],
    languages: ['en'],
  } }));
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: {
    categories, pages: [home], page: home, homePageSlug: 'home', reactions: [],
  } }));
  await page.goto(fixture.origin + '/handbook');
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' });
  await expect(trail.getByRole('listitem')).toHaveText(['Handbook', 'Home']);
  await expect(trail.getByRole('link', { name: 'Handbook' })).toHaveAttribute('href', '/handbook');
  await expect(trail.locator('[aria-current="page"]')).toHaveText('Home');
  const footer = page.getByRole('contentinfo');
  await expect(footer).toContainText(/© \d{4} Wiki/);
  await expect(footer).not.toContainText('Site loaded in');
});

test('previous and next follow the sidebar order across categories', async ({ page }) => {
  const orderedCategories = [
    { id: 30, parent_id: null, sort_order: 0, is_open: 1, names: { en: 'Guides' } },
    { id: 10, parent_id: null, sort_order: 1, is_open: 1, names: { en: 'Reference' } },
    { id: 20, parent_id: 30, sort_order: 2, is_open: 0, names: { en: 'Advanced' } },
  ];
  const inApiOrder = [
    { id: 1, slug: 'welcome', category_id: null, titles: { en: 'Welcome' } },
    { id: 2, slug: 'reference', category_id: 10, titles: { en: 'Reference page' } },
    { id: 3, slug: 'advanced', category_id: 20, titles: { en: 'Advanced guide' } },
    { id: 6, slug: 'start', category_id: 30, sort_order: 0, titles: { en: 'Start here' } },
    { id: 5, slug: 'draft', category_id: 30, sort_order: 1, publication_status: 'draft', titles: { en: 'Draft' } },
    { id: 4, slug: 'install', category_id: 30, sort_order: 2, titles: { en: 'Installation' } },
  ];
  await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted;path=/'; });
  await page.route('**/api/config', route => route.fulfill({ json: {
    site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Docs' }, { slug: 'handbook', name: 'Handbook' }],
    languages: ['en'],
  } }));
  await page.route(/\/api\/pages(?:\?.*)?$/, route => {
    expect(route.request().headers()['x-wiki-space']).toBe('handbook');
    const slug = new URL(route.request().url()).searchParams.get('slug') || 'welcome';
    return route.fulfill({ json: {
      categories: orderedCategories, pages: inApiOrder,
      page: inApiOrder.find(item => item.slug === slug) || null, homePageSlug: 'welcome',
    } });
  });
  const pagination = page.getByRole('navigation', { name: 'Previous and next page' });
  const previous = pagination.getByRole('link', { name: /^Previous/ });
  const next = pagination.getByRole('link', { name: /^Next/ });
  await page.goto(fixture.origin + '/handbook');
  await expect(pagination).toBeVisible();
  await expect(previous).toHaveCount(0);

  for (const [slug, title, previousPath] of [
    ['start', 'Start here', '/handbook'],
    ['install', 'Installation', '/handbook/start'],
    ['advanced', 'Advanced guide', '/handbook/install'],
    ['reference', 'Reference page', '/handbook/advanced'],
  ]) {
    await expect(next).toHaveAttribute('href', '/handbook/' + slug);
    await next.click();
    await expect(page).toHaveURL(fixture.origin + '/handbook/' + slug);
    await expect(page.getByRole('article', { name: title, exact: true })).toBeVisible();
    await expect(previous).toHaveAttribute('href', previousPath);
  }
  await expect(next).toHaveCount(0);
  await previous.click();
  await expect(page).toHaveURL(fixture.origin + '/handbook/advanced');
});

test('articles load independently and reuse the same space navigation', async ({ page }) => {
  let finishNavigation;
  const navigationReady = new Promise(resolve => { finishNavigation = resolve; });
  const requestedPages = [];
  let navigationRequests = 0;

  await page.route(/\/api\/pages(?:\?.*)?$/, async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('view') === 'navigation') {
      navigationRequests++;
      await navigationReady;
      return route.fulfill({ json: { categories, pages, homePageSlug: 'intro' } });
    }
    expect(params.get('view')).toBe('page');
    const slug = params.get('slug');
    requestedPages.push(slug);
    return route.fulfill({ json: {
      homePageSlug: 'intro',
      page: slug === 'quick'
        ? { ...pages[1], content: { en: '<h1>Quick start</h1><div data-math="block">x^2</div>' } }
        : pages[0],
    } });
  });

  const assets = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/wiki-assets/')) assets.push(request.url());
  });
  try {
    await page.goto(fixture.origin);
    await expect(page.getByRole('article')).toContainText('Existing documentation stays intact.');
    expect(requestedPages).toEqual([null]);
    expect(assets.some(url => /katex|math-renderer/i.test(url))).toBe(false);
  } finally {
    finishNavigation();
  }

  if (page.viewportSize().width < 1024) {
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  }
  await navigation(page).getByRole('link', { name: 'Quick start', exact: true }).click();
  await expect(page.getByRole('article')).toContainText('Quick start');
  await expect(page.getByRole('article').locator('.katex')).toBeVisible();
  expect(requestedPages).toEqual([null, 'quick']);
  expect(navigationRequests).toBe(1);
});
