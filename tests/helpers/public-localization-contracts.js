import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {startPublicProfileServer} from './public-profile-server.cjs';
export function registerPublicLocalizationTests() {
let fixture,avatar;
const codes=['en','es','de','fr','pt-BR'];
const catalogs=Object.fromEntries(codes.map(code=>[code,JSON.parse(fs.readFileSync(path.join(process.cwd(),'languages',`language_${code}.json`),'utf8'))]));
test.beforeAll(async()=>{fixture=await startPublicProfileServer();avatar=await sharp({create:{width:800,height:500,channels:3,background:'#4682b4'}}).png().toBuffer();});
test.afterAll(async()=>{await fixture?.close();});
async function prepare(page,lang,width){
 await page.setViewportSize({width,height:1000});
 await page.addInitScript(lang=>{localStorage.setItem('wiki-language',lang);localStorage.setItem('wiki-theme','dark');document.cookie='teralth_cookie_consent=accepted;path=/';},lang);
 await page.route('**/languages/language_*.json',route=>{const code=path.basename(new URL(route.request().url()).pathname).slice(9,-5);return route.fulfill({json:catalogs[code]||{}});});
 await page.route('**/api/config',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),languages:codes}});});
 await page.route('**/api/auth/me',async route=>{const response=await route.fetch(),data=await response.json();if(data.user)data.user.avatar='/images/fixture-avatar.png';await route.fulfill({response,json:data});});
 await page.route('**/images/fixture-avatar.png',route=>route.fulfill({contentType:'image/png',body:avatar}));
 const initial=await(await page.request.get(fixture.origin+'/api/auth/me')).json();
 await page.request.post(fixture.origin+'/fixture/session/1',{headers:{'x-csrf-token':initial.csrfToken}});
 const auth=await(await page.request.get(fixture.origin+'/api/auth/me')).json();
 const setup=await page.request.put(fixture.origin+'/api/profile/public',{headers:{'x-csrf-token':auth.csrfToken,Origin:fixture.origin},data:{is_public:true,biography:'<p>Original biography</p>',feed_policy:'everyone',show_name:false,show_email:false,show_avatar:true,show_role:true,show_joined:false,show_presence:false,show_followers:true,show_activity:true}});
 expect(setup.ok(),await setup.text()).toBe(true);
 await page.route('**/api/profile',async route=>{const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,connections:[{provider:'google',name:'Google',linked:{displayName:'google@example.test'}},{provider:'discord',name:'Discord',linked:{displayName:'discord_user'}},{provider:'github',name:'GitHub',linked:{displayName:'github-user'}}]}});});
}
for(const lang of codes)for(const width of [390,1440])test(`public translations, editor controls and account identities in ${lang} at ${width}px`,async({page})=>{
 const t=catalogs[lang];await prepare(page,lang,width);
 const doc={id:1,slug:'guide',titles:{en:'Original title'},content:{en:'<h1>Original title</h1><p>Original documentation.</p>'}};
 await page.route(/\/api\/pages(?:\?.*)?$/,route=>route.fulfill({json:{page:doc,pages:[doc],categories:[],reactions:[]}}));
 await page.goto(fixture.origin);await expect(page.locator('.feedback > span')).toHaveText(t['Was this page helpful?']);
 await expect(page.locator('#article')).toContainText('Original documentation.');
 if(width<768)await page.locator('.mobile-menu-button').click();
 await expect(page.locator('.sidebar .search-button > span')).toHaveText(t['Search…']);
 await expect(page.locator('.sidebar .search-button')).toHaveAccessibleName(t['Search…']);
 await page.goto(fixture.origin+'/settings/connections');
 await expect(page.locator('h1')).toHaveText(t.Connections);
 for(const [provider,label]of [['google','google@example.test'],['discord','@discord_user'],['github','@github-user']]){
  const row=page.locator('.settings-row').filter({has:page.locator(`[data-profile-provider="${provider}"]`)});
  await expect(row.locator('i.fa-brands')).toHaveClass(`fa-brands fa-${provider}`);
  await expect(row.locator('p')).toHaveText(t['Connected as']+' '+label);
  await expect(row.locator('p strong')).toHaveCSS('font-weight','700');
 }
 await page.goto(fixture.origin+'/settings/public');
 await expect(page.locator('h1')).toHaveText(t['Public profile']);
 await page.locator('#profileBiography').click();
 const bold=page.locator('#biography-toolbar .tox-tbtn').filter({hasText:/^$/}).and(page.locator(`[aria-label="${t.Bold}"]`));
 await expect(bold).toBeVisible();
 const colors=()=>bold.evaluate(node=>({button:getComputedStyle(node).backgroundColor,icon:getComputedStyle(node.querySelector('svg')).fill,toolbar:getComputedStyle(node.closest('.tox-toolbar__primary')||node.parentElement).backgroundColor}));
 let paint=await colors();expect(paint.button).not.toBe('rgb(255, 255, 255)');expect(paint.icon).not.toBe(paint.toolbar);
 if(lang==='es')await page.screenshot({path:test.info().outputPath('biography-dark.png')});
 await page.evaluate(()=>window.tinymce.get('profileBiography').setContent('<p>Unsaved biography survives language change.</p>'));
 await page.locator('#themeToggle').click();await expect(page.locator('body')).toHaveClass(/light/);
 paint=await colors();expect(paint.icon).not.toBe(paint.toolbar);
 if(lang==='es')await page.screenshot({path:test.info().outputPath('biography-light.png')});
 const next=lang==='es'?'en':'es';
 await page.locator('#languageButton').click();await page.locator(`#languageMenu [data-lang="${next}"]`).click();
 await expect(page.locator('h1')).toHaveText(catalogs[next]['Public profile']);
 await expect.poll(()=>page.evaluate(()=>window.tinymce?.get('profileBiography')?.options.get('language'))).toBe('txwiki-'+next);
 await expect.poll(()=>page.evaluate(()=>{const editor=window.tinymce?.get('profileBiography');return editor?.initialized?editor.getContent():'';})).toContain('Unsaved biography survives language change.');
 await expect(page).toHaveTitle(catalogs[next]['Public profile']+' · Wiki');
 await page.goto(fixture.origin+'/profile/1/feed');
 await expect(page.locator('#profileFeedForm')).toBeVisible();
 await expect(page.locator('.profile-name .badge')).toHaveText(t.User);
 const image=page.locator('#profileFeedForm .avatar img');await expect(image).toBeVisible();
 await expect(image).toHaveJSProperty('naturalWidth',800);
 const box=await image.boundingBox();expect(box.width,JSON.stringify(await image.evaluate(node=>({image:node.getBoundingClientRect().toJSON(),parent:node.parentElement.getBoundingClientRect().toJSON(),flex:getComputedStyle(node.parentElement).flex,grid:getComputedStyle(node.parentElement).gridTemplateColumns})))).toBeLessThanOrEqual(28);expect(box.height).toBeLessThanOrEqual(28);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 if(lang==='es')await page.screenshot({path:test.info().outputPath('feed-avatar.png')});
 await page.goto(fixture.origin+'/settings/security');
 await expect(page.locator('#passkeyName')).toHaveValue(t['My passkey']);
 await page.locator('#passkeyName').fill('Personal device');
 await page.locator('#languageButton').click();await page.locator(`#languageMenu [data-lang="${next}"]`).click();
 await expect(page.locator('h1')).toHaveText(catalogs[next].Security);
 await expect(page.locator('#passkeyName')).toHaveValue('Personal device');
});
}
