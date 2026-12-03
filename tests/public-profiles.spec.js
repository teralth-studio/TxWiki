import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const {startPublicProfileServer}=require('./helpers/public-profile-server.cjs');
let fixture;
const flags=['show_name','show_email','show_avatar','show_role','show_joined','show_presence','show_followers','show_activity'];
const preferences=(extra={})=>({is_public:true,biography:'<h2>About this author</h2><p>Clear <strong>documentation</strong> for everyone.</p>',...Object.fromEntries(flags.map(key=>[key,false])),feed_policy:'everyone',show_followers:true,...extra});
async function request(page,url,method='GET',body){return page.evaluate(async({url,method,body})=>{const me=await(await fetch('/api/auth/me')).json();const res=await fetch(url,{method,headers:{'content-type':'application/json','x-csrf-token':me.csrfToken},body:body===undefined?undefined:JSON.stringify(body)});return{status:res.status,data:await res.json()};},{url,method,body});}
async function login(page,id=1){await request(page,'/fixture/session/'+id,'POST');}
test.beforeEach(async({page})=>{fixture=await startPublicProfileServer();await page.addInitScript(()=>{document.cookie='teralth_cookie_consent=accepted; path=/';localStorage.setItem('wiki-theme','dark');});await page.goto(fixture.origin+'/login');await expect(page.locator('#passkeyLogin')).toBeVisible();await login(page);await request(page,'/api/profile/public','GET');await request(page,'/api/profile/public','PUT',preferences());});
test.afterEach(async()=>{await fixture.close();});

test('public profile has independent URLs, private fields and responsive themed blocks without an editor',async({page})=>{
  await request(page,'/fixture/logout','POST');
  const editorRequests=[];page.on('request',req=>{if(req.url().includes('/vendor/tinymce/'))editorRequests.push(req.url());});
  await page.goto(fixture.origin+'/user/1');await expect(page.locator('.public-profile-name h1')).toHaveText('user1');
  await expect(page.locator('.public-bio strong')).toHaveText('documentation');await expect(page.locator('.public-personal-info')).not.toContainText('user1@example.test');
  await expect(page.locator('#sidebar')).toBeHidden();await expect(page.locator('.topbar')).toBeVisible();await expect(page.locator('.tox')).toHaveCount(0);expect(editorRequests).toEqual([]);
  const hero=await page.locator('.public-profile-hero').boundingBox(),navbar=await page.locator('.topbar').boundingBox();expect(hero.y-navbar.y-navbar.height).toBeGreaterThanOrEqual(16);expect(hero.y-navbar.y-navbar.height).toBeLessThan(80);
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const theme of ['light','dark']){const light=await page.locator('body').evaluate(body=>body.classList.contains('light'));if(light!==(theme==='light'))await page.locator('#themeToggle').click();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await page.screenshot({path:test.info().outputPath(`public-profile-${width}-${theme}.png`),fullPage:true});}
  }
  const audit=await new AxeBuilder({page}).include('.public-user-profile').analyze();expect(audit.violations).toEqual([]);
  await page.getByRole('link',{name:'Feed',exact:true}).click();await expect(page).toHaveURL(fixture.origin+'/user/1/feed');await expect(page.locator('#publicProfileSection')).toContainText('Sign in to participate.');await page.reload();await expect(page.locator('#publicProfileSection h2')).toHaveText('Feed');
});

test('private settings save simple TinyMCE content, banner and visibility while advanced tools remain absent',async({page})=>{
  await page.goto(fixture.origin+'/profile/public');
  await expect(page.locator('#savePublicProfile')).toBeEnabled();
  await expect(page.getByRole('switch',{name:'Make my profile public',exact:true})).toBeChecked();
  await expect(page.locator('.tox-menubar')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Bold',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>window.tinymce.get('profileBiography').options.get('plugins'))).toEqual(['link','image','table','lists']);
  await page.evaluate(()=>window.tinymce.get('profileBiography').setContent('<p>Updated biography <em>live</em><script>alert(1)</script></p>'));
  await page.getByRole('switch',{name:'Email address',exact:true}).check();
  const sharp=require('sharp');const bytes=await sharp({create:{width:60,height:30,channels:3,background:'#777777'}}).png().toBuffer();
  await page.locator('#profileBannerUpload').setInputFiles({name:'banner.png',mimeType:'image/png',buffer:bytes});
  await page.getByRole('button',{name:'Upload banner',exact:true}).click();await expect(page.locator('#profileBannerPreview img')).toBeVisible();
  await page.locator('#savePublicProfile').click();await expect(page.locator('#savePublicProfile')).toBeEnabled();
  await page.reload();await expect(page.locator('#savePublicProfile')).toBeEnabled();await expect(page.locator('#profileBiography')).toContainText('Updated biography');await expect(page.getByRole('switch',{name:'Email address',exact:true})).toBeChecked();
  await page.goto(fixture.origin+'/user/1');await expect(page.locator('.public-profile-banner')).toBeVisible();await expect(page.locator('.public-bio em')).toHaveText('live');await expect(page.locator('.public-personal-info')).toContainText('user1@example.test');
  await page.goto(fixture.origin+'/profile/public');await expect(page.locator('#savePublicProfile')).toBeEnabled();await page.getByRole('switch',{name:'Make my profile public',exact:true}).uncheck();await page.locator('#savePublicProfile').click();await expect(page.locator('#savePublicProfile')).toBeEnabled();await request(page,'/fixture/logout','POST');await page.goto(fixture.origin+'/user/1');await expect(page.locator('h1')).toHaveText('Profile unavailable');expect((await request(page,'/api/users/1/banner')).status).toBe(404);
});

test('authenticated feed writes, replies, moderation, following and activity respect privacy changes',async({page})=>{
  await login(page,2);await request(page,'/api/profile/public');await request(page,'/api/profile/public','PUT',preferences());
  await page.goto(fixture.origin+'/user/1/feed');await page.getByRole('button',{name:'Follow',exact:true}).click();await expect(page.getByRole('button',{name:'Unfollow',exact:true})).toBeVisible();
  await page.locator('#feedMessage').fill('<img src=x onerror=alert(1)> Public message');await page.locator('#profileFeedForm button').click();await expect(page.locator('.public-feed-body')).toContainText('<img src=x onerror=alert(1)>');await expect(page.locator('.public-feed-post img')).toHaveCount(0);
  await page.getByRole('button',{name:'Reply',exact:true}).click();const dialog=page.locator('dialog.tx-dialog');await expect(dialog).toBeVisible();await dialog.locator('.dialog-cancel').click();await expect(dialog).toHaveCount(0);
  await login(page,1);await request(page,'/api/profile/public','PUT',preferences({show_activity:true,show_presence:true}));await page.goto(fixture.origin+'/user/1/feed');await page.getByRole('button',{name:'Reply',exact:true}).click();await dialog.locator('textarea').fill('Owner response');await dialog.locator('.dialog-confirm').click();await expect(page.locator('.public-feed-reply')).toContainText('Owner response');
  await page.getByRole('link',{name:'Followers',exact:true}).click();await expect(page.locator('.public-people-list')).toContainText('user2');
  await page.goto(fixture.origin+'/profile/public');await expect(page.locator('#savePublicProfile')).toBeEnabled();await page.locator('#savePublicProfile').click();await expect(page.locator('#savePublicProfile')).toBeEnabled();
  await page.goto(fixture.origin+'/user/1/activity');await expect(page.locator('.public-activity-list')).toContainText('Updating their profile');
  await request(page,'/api/profile/public','PUT',preferences({show_activity:false,show_followers:false}));await request(page,'/fixture/logout','POST');expect((await request(page,'/api/users/1/activity')).status).toBe(404);expect((await request(page,'/api/users/1/followers')).status).toBe(404);
});

test('last edited author opens the stable public profile URL',async({page})=>{
  let id=1;const doc=()=>({id:9,slug:'guide',titles:{en:'Guide'},content:{en:'<h1>Guide</h1><p>Documentation.</p>'},updated_at:'2026-12-02T12:00:00Z',updated_by:id,updated_by_name:id?'user1':'System'});
  await page.route(/\/api\/pages(?:\/[^?]*)?(?:\?.*)?$/,route=>route.fulfill({json:{pages:[doc()],categories:[],page:doc(),homePageSlug:'guide',reactions:[]}}));
  await page.goto(fixture.origin+'/guide');const author=page.locator('#lastEdited a.editor-chip');await expect(author).toHaveText('USuser1');await expect(author).toHaveAttribute('href','/user/1');
  for(const theme of ['dark','light']){
    if(await page.locator('body').evaluate(body=>body.classList.contains('light'))!==(theme==='light'))await page.locator('#themeToggle').click();
    const appearance=await author.evaluate(link=>{
      const original=document.createElement('span');original.className='editor-chip';original.innerHTML=link.innerHTML;link.after(original);
      const read=node=>{const css=getComputedStyle(node);return Object.fromEntries(['display','alignItems','gap','padding','marginLeft','borderRadius','borderLeftWidth','borderLeftColor','borderRightWidth','borderRightColor','color','textDecorationLine'].map(key=>[key,css[key]]));};
      const result={link:read(link),original:read(original)};original.remove();return result;
    });
    expect(appearance.link).toEqual(appearance.original);
    await author.screenshot({path:test.info().outputPath(`author-chip-${theme}.png`)});
  }
  const bounds=await author.boundingBox();await author.click({position:{x:bounds.width-2,y:bounds.height/2}});await expect(page).toHaveURL(fixture.origin+'/user/1');await expect(page.locator('.public-profile-name h1')).toHaveText('user1');
  id=null;await page.goto(fixture.origin+'/guide');await expect(page.locator('#lastEdited')).toContainText('System');await expect(page.locator('#lastEdited a.editor-chip')).toHaveCount(0);
});

test('account settings show the thirty-day username restriction and keep other fields editable',async({page})=>{
  await page.goto(fixture.origin+'/profile/settings');const username=page.locator('#profileSettings [name=username]');await expect(username).toBeEditable();await username.fill('new-username');await page.locator('#profileSettings [name=fullName]').fill('Full Name');await page.locator('#profileSettings button[type=submit]').click();await expect(username).not.toBeEditable();await expect(page.locator('#usernameChangeHelp')).toContainText('Available from:');
  await page.reload();await expect(username).toHaveValue('new-username');await expect(username).not.toBeEditable();await page.locator('#profileSettings [name=fullName]').fill('Updated Name');await page.locator('#profileSettings button[type=submit]').click();await expect(page.locator('#profileSettings [name=fullName]')).toHaveValue('Updated Name');expect((await request(page,'/api/profile','PUT',{username:'blocked',fullName:'Updated Name',preferredLanguage:'en'})).status).toBe(409);
  await page.goto(fixture.origin+'/user/1');await expect(page.locator('.public-profile-name h1')).toHaveText('new-username');
});

test('personal account forms stay readable and accessible across screen sizes and themes',async({page})=>{
  for(const section of ['settings','public']){
    await page.goto(fixture.origin+'/profile/'+section);
    const ready=page.locator(section==='public'?'#savePublicProfile':'#profileSettings button[type=submit]');
    await expect(ready).toBeEnabled();
    for(const width of [320,768,1440]){
      await page.setViewportSize({width,height:1000});
      for(const theme of ['dark','light']){
        const light=await page.locator('body').evaluate(body=>body.classList.contains('light'));
        if(light!==(theme==='light'))await page.locator('#themeToggle').click();
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const panel=page.locator('#profileContent');
        expect(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
        if(section==='settings'&&width===1440){
          const name=await page.locator('#profileSettings [name=fullName]').boundingBox();
          const language=await page.locator('#profileSettings [name=preferredLanguage]').boundingBox();
          expect(Math.abs(name.y-language.y)).toBeLessThan(2);
          expect(name.x+name.width).toBeLessThan(language.x);
        }
        await page.screenshot({path:test.info().outputPath(`account-${section}-${width}-${theme}.png`),fullPage:true});
      }
    }
    const audit=await new AxeBuilder({page}).include('#profileContent').analyze();
    expect(audit.violations).toEqual([]);
  }
});
