import {test,expect} from '@playwright/test';
const {startPublicProfileServer}=require('../helpers/public-profile-server.cjs');
let fixture;
test.beforeEach(async({page})=>{
  fixture=await startPublicProfileServer();
  await page.addInitScript(()=>{document.cookie='teralth_cookie_consent=accepted;path=/';});
  await page.goto(fixture.origin+'/login');await expect(page.locator('#passkeyLogin')).toBeVisible();
  await page.evaluate(async()=>{const me=await(await fetch('/api/auth/me')).json();await fetch('/fixture/session/1',{method:'POST',headers:{'x-csrf-token':me.csrfToken}});const auth=await(await fetch('/api/auth/me')).json();await fetch('/api/profile/public');const flags=Object.fromEntries(['show_name','show_email','show_avatar','show_role','show_joined','show_presence','show_followers','show_activity'].map(key=>[key,false]));const response=await fetch('/api/profile/public',{method:'PUT',headers:{'content-type':'application/json','x-csrf-token':auth.csrfToken},body:JSON.stringify({...flags,is_public:true,biography:'<h2>About</h2><p>Public documentation author.</p>',show_followers:true,show_activity:true,feed_policy:'everyone'})});if(!response.ok)throw Error('Could not initialize the public-profile fixture: '+response.status);});
});
test.afterEach(async()=>fixture?.close());
for(const theme of ['light','dark']){
  test(`Lovable wiki touch navigation, outline and search in ${theme}`,async({page})=>{
    await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
    const article={id:1,slug:'guide',titles:{en:'Mobile guide'},content:{en:'<h1>Mobile guide</h1>'+Array.from({length:15},(_,i)=>'<h2>Section '+i+'</h2><p>'+('Documentation. '.repeat(35))+'</p>').join('')},updated_by:1,updated_by_name:fixture.usernames[1],updated_at:'2026-12-04T12:00:00Z',tags:['Guide']};
    await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{pages:[article],categories:[],page:article,reactions:[]}}));
    await page.goto(fixture.origin);await expect(page.locator('#article h1')).toHaveText('Mobile guide');
    await page.getByRole('button',{name:'Open navigation',exact:true}).tap();await expect(page.locator('.sidebar.drawer')).toBeVisible();await page.locator('.drawer-backdrop').tap({position:{x:page.viewportSize().width-10,y:150}});await expect(page.locator('.sidebar.drawer')).toHaveCount(0);
    await page.locator('.mobile-wiki-bar').getByRole('button',{name:'On this page',exact:true}).tap();await page.locator('.toc-list button').last().scrollIntoViewIfNeeded();await page.locator('.toc-list button').last().tap();await expect(page.locator('#article h2').last()).toBeInViewport();
    await page.getByRole('button',{name:'Search documentation',exact:true}).tap();await expect(page.locator('#searchDialog')).toBeVisible();await expect(page.locator('#searchInput')).toBeFocused();await page.getByRole('dialog').getByRole('button',{name:'Close dialog'}).tap();await expect(page.locator('#searchDialog')).toHaveCount(0);
    await page.locator('#languageButton').tap();await expect(page.locator('#languageMenu')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  });
  test(`Lovable profiles and personal settings support touch in ${theme}`,async({page})=>{
    await page.addInitScript(theme=>localStorage.setItem('wiki-theme',theme),theme);
    await page.goto(fixture.origin+'/profile/1');await expect(page.locator('.profile-name h1')).toContainText(fixture.usernames[1]);await page.getByRole('button',{name:'Feed',exact:true}).tap();await expect(page).toHaveURL(/\/profile\/1\/feed$/);await expect(page.locator('#feedMessage')).toBeVisible();
    await page.goto(fixture.origin+'/settings/settings');await expect(page.locator('#profileSettings')).toBeVisible();await page.locator('[name=fullName]').fill('Mobile author');await page.locator('#profileSettings button[type=submit]').tap();await expect(page.locator('.production-toast')).toBeVisible();await page.reload();await expect(page.locator('[name=fullName]')).toHaveValue('Mobile author');
    await page.getByRole('button',{name:'Open navigation',exact:true}).tap();await expect(page.locator('.settings-sidebar.drawer')).toBeVisible();await page.locator('.settings-sidebar').getByRole('button',{name:'Security',exact:true}).tap();await expect(page).toHaveURL(/\/settings\/security$/);await expect(page.locator('#profileEnable2fa,#profileDisable2fa')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  });
}
