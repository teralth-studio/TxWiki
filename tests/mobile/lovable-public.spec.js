import {test,expect} from '@playwright/test';
const {startPublicProfileServer}=require('../helpers/public-profile-server.cjs');
let fixture;
test.beforeEach(async({page})=>{
  fixture=await startPublicProfileServer();
  await page.addInitScript(()=>{document.cookie='teralth_cookie_consent=accepted;path=/';localStorage.setItem('txwiki.lang','en');});
  await page.goto(fixture.origin+'/login');await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
  await page.evaluate(async()=>{const me=await(await fetch('/api/auth/me')).json();await fetch('/fixture/session/1',{method:'POST',headers:{'x-csrf-token':me.csrfToken}});const auth=await(await fetch('/api/auth/me')).json();await fetch('/api/profile/public');const flags=Object.fromEntries(['show_name','show_email','show_avatar','show_role','show_joined','show_presence','show_followers','show_activity'].map(key=>[key,false]));const response=await fetch('/api/profile/public',{method:'PUT',headers:{'content-type':'application/json','x-csrf-token':auth.csrfToken},body:JSON.stringify({...flags,is_public:true,biography:'<h2>About</h2><p>Public documentation author.</p>',show_followers:true,show_activity:true,feed_policy:'everyone'})});if(!response.ok)throw Error('Could not initialize the public-profile fixture: '+response.status);});
});
test.afterEach(async()=>fixture?.close());
for (const theme of ['light', 'dark']) {
  test(`public wiki touch navigation, outline and search in ${theme}`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem('txwiki.theme', theme), theme);
    const article = { id: 1, slug: 'guide', titles: { en: 'Mobile guide' },
      content: { en: Array.from({ length: 15 }, (_, i) => '<h2>Section ' + i + '</h2><p>' + 'Documentation. '.repeat(35) + '</p>').join('') },
      tags: ['Guide'] };
    await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: { pages: [article], categories: [], page: article, reactions: [] } }));
    await page.goto(fixture.origin);
    await expect(page.getByRole('heading', { name: 'Mobile guide' })).toBeVisible();
    await page.getByRole('button', { name: 'Open navigation', exact: true }).tap();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('navigation', { name: 'Pages in this space' })).toBeVisible();
    await drawer.getByRole('button', { name: /Search/ }).tap();
    await expect(page.getByRole('dialog').getByRole('combobox')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close search', exact: true }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.locator('article summary').first().tap();
    await page.getByRole('link', { name: 'Section 14', exact: true }).tap();
    await expect(page.getByRole('heading', { name: 'Section 14' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  });
  test(`profiles and personal settings support touch in ${theme}`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem('txwiki.theme', theme), theme);
    await page.goto(fixture.origin + '/profile/1');
    await expect(page.getByRole('heading', { name: new RegExp(fixture.usernames[1]) })).toBeVisible();
    await page.getByRole('link', { name: 'Posts', exact: true }).tap();
    await expect(page).toHaveURL(/\/profile\/1\/posts$/);
    await expect(page.locator('main textarea').first()).toBeVisible();
    await page.goto(fixture.origin + '/settings/settings');
    const field = page.getByRole('textbox', { name: 'Full name' });
    await field.fill('Mobile author');
    await page.getByRole('button', { name: 'Save', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await page.reload();
    await expect(field).toHaveValue('Mobile author');
    const securityLink = page.getByRole('link', { name: 'Security', exact: true });
    await expect(securityLink).toBeVisible();
    await securityLink.tap();
    await expect(page).toHaveURL(/\/settings\/security$/);
    await expect(page.getByRole('region', { name: 'Passkeys', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  });
}
