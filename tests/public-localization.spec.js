import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {startPublicProfileServer} from './helpers/public-profile-server.cjs';
let fixture,avatar;
const codes=['en','es','de','fr','pt-BR'];
const catalogs=Object.fromEntries(codes.map(code=>[code,JSON.parse(fs.readFileSync(path.join(process.cwd(),'languages',`language_${code}.json`),'utf8'))]));
test.beforeAll(async()=>{fixture=await startPublicProfileServer();avatar=await sharp({create:{width:800,height:500,channels:3,background:'#4682b4'}}).png().toBuffer();});
test.afterAll(async()=>{await fixture?.close();});
async function prepare(page,lang,width){
 await page.setViewportSize({width,height:1000});
 await page.addInitScript(lang=>{localStorage.setItem('txwiki.lang',lang);localStorage.setItem('txwiki.theme','dark');document.cookie='teralth_cookie_consent=accepted;path=/';},lang);
 await page.route('**/languages/language_*.json',route=>{const code=path.basename(new URL(route.request().url()).pathname).slice(9,-5);return route.fulfill({json:catalogs[code]||{}});});
 await page.route('**/api/config',async route=>{const response=await route.fetch();await route.fulfill({response,json:{...await response.json(),languages:codes}});});
 await page.route('**/api/auth/me',async route=>{const response=await route.fetch(),data=await response.json();if(data.user)data.user.avatar='/media/fixture-avatar.png';await route.fulfill({response,json:data});});
 await page.route('**/media/fixture-avatar.png',route=>route.fulfill({contentType:'image/png',body:avatar}));
 const initial=await(await page.request.get(fixture.origin+'/api/auth/me')).json();
 await page.request.post(fixture.origin+'/fixture/session/1',{headers:{'x-csrf-token':initial.csrfToken}});
 const auth=await(await page.request.get(fixture.origin+'/api/auth/me')).json();
 const setup=await page.request.put(fixture.origin+'/api/profile/public',{headers:{'x-csrf-token':auth.csrfToken,Origin:fixture.origin},data:{is_public:true,biography:'<p>Original biography</p>',feed_policy:'everyone',show_name:false,show_email:false,show_avatar:true,show_role:true,show_joined:false,show_presence:false,show_followers:true,show_activity:true}});
 expect(setup.ok(),await setup.text()).toBe(true);
 await page.route('**/api/profile',async route=>{const response=await route.fetch(),data=await response.json();await route.fulfill({response,json:{...data,connections:[{provider:'google',name:'Google',linked:{displayName:'google@example.test'}},{provider:'discord',name:'Discord',linked:{displayName:'discord_user'}},{provider:'github',name:'GitHub',linked:{displayName:'github-user'}}]}});});
}
const labels = {
  en: ['Account settings', 'Biography', 'Search…'],
  es: ['Ajustes de la cuenta', 'Biografía', 'Buscar…'],
  de: ['Kontoeinstellungen', 'Biografie', 'Suchen…'],
  fr: ['Paramètres du compte', 'Biographie', 'Rechercher…'],
  'pt-BR': ['Configurações da conta', 'Biografia', 'Buscar…'],
};
for (const lang of codes) for (const width of [390, 1440]) {
  test(`public translations, account identities and editor controls in ${lang} at ${width}px`, async ({ page }) => {
    await prepare(page, lang, width);
    const doc = { id: 1, slug: 'guide', titles: { en: 'Original title' }, content: { en: '<p>Original documentation.</p>' } };
    await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: { page: doc, pages: [doc], categories: [], reactions: [] } }));
    await page.goto(fixture.origin);
    await expect(page.getByRole('article')).toContainText('Original documentation.');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog').getByRole('combobox')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto(fixture.origin + '/settings/connections');
    for (const identity of ['google@example.test', 'discord_user', 'github-user']) await expect(page.getByText(new RegExp(identity))).toBeVisible();
    await page.goto(fixture.origin + '/settings/public');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    const field = page.locator('[contenteditable=true]');
    await expect(field).toContainText('Original biography');
    await field.fill('Unsaved biography survives theme changes.');
    await page.getByRole('banner').getByRole('button', { name: /Switch to light theme|Cambiar al? tema claro|Passer au th.me clair|Zum hellen Design wechseln|Mudar para o tema claro/i }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(field).toContainText('Unsaved biography survives theme changes.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goto(fixture.origin + '/profile/1/posts');
    const form = page.locator('main form').first();
    await expect(form.locator('textarea')).toBeVisible();
    const image = form.locator('img');
    await expect(image).toBeVisible();
    expect((await image.boundingBox()).width).toBeLessThanOrEqual(40);
  });
}


test('public language picker lists only enabled languages, including installed custom languages', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('txwiki.lang', 'de');
    document.cookie = 'teralth_cookie_consent=accepted;path=/';
  });
  await page.route('**/api/config', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: {
      ...await response.json(),
      languages: ['en', 'it'],
      languageCatalog: [
        { code: 'en', name: 'English', enabled: true },
        { code: 'de', name: 'Deutsch', enabled: false },
        { code: 'it', name: 'Italiano', enabled: true },
      ],
    } });
  });
  await page.route('**/languages/language_it.json', route => route.fulfill({ json: { 'Idioma': 'Lingua' } }));
  const article = { id: 1, slug: 'home', titles: { en: 'Home' }, content: { en: '<p>Documentation.</p>' } };
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: { page: article, pages: [article], categories: [], homePageSlug: 'home' } }));
  await page.goto(fixture.origin);
  await page.getByRole('button', { name: 'Language: English' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Deutsch' })).toHaveCount(0);
  await page.getByRole('menuitemradio', { name: 'Italiano' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.getByRole('button', { name: 'Lingua: Italiano' })).toBeVisible();
});
