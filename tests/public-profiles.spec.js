import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const {startPublicProfileServer}=require('./helpers/public-profile-server.cjs');
let fixture;
const flags=['show_name','show_email','show_avatar','show_role','show_joined','show_presence','show_followers','show_activity'];
const preferences=(extra={})=>({is_public:true,biography:'<h2>About this author</h2><p>Clear <strong>documentation</strong> for everyone.</p>',...Object.fromEntries(flags.map(key=>[key,false])),feed_policy:'everyone',show_followers:true,...extra});
async function request(page,url,method='GET',body){return page.evaluate(async({url,method,body})=>{const me=await(await fetch('/api/auth/me')).json();const res=await fetch(url,{method,headers:{'content-type':'application/json','x-csrf-token':me.csrfToken},body:body===undefined?undefined:JSON.stringify(body)});return{status:res.status,data:await res.json()};},{url,method,body});}
async function login(page,id=1){await request(page,'/fixture/session/'+id,'POST');}
test.beforeEach(async({page})=>{fixture=await startPublicProfileServer();await page.addInitScript(()=>{document.cookie='teralth_cookie_consent=accepted; path=/';localStorage.setItem('txwiki.theme','dark');localStorage.setItem('txwiki.lang','en');});await page.goto(fixture.origin+'/login');await expect(page.getByRole('button',{name:'Sign in with a passkey'})).toBeVisible();await login(page);await request(page,'/api/profile/public','GET');await request(page,'/api/profile/public','PUT',preferences());});
test.afterEach(async()=>{await fixture.close();});

const main = page => page.getByRole('main');
const save = page => page.getByRole('button', { name: 'Save', exact: true });
const toggleTheme = page => page.getByRole('button', { name: /Switch to .* theme/ });
const publicUrl = '/profile/1';
async function expectImageWidth(locator, width) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.evaluate(image => image instanceof HTMLCanvasElement ? image.width : image.naturalWidth, undefined, { timeout: 1000 })).toBe(width);
}

test('profile email preferences can be saved and reloaded independently', async ({ page }) => {
  await page.goto(fixture.origin + '/settings/notifications');
  const follower = main(page).getByRole('switch', { name: /New follower/ });
  const post = main(page).getByRole('switch', { name: 'New post on your profile', exact: true });
  const reply = main(page).getByRole('switch', { name: 'Replies', exact: true });
  await expect(follower).toBeChecked();
  await expect(post).toBeChecked();
  await expect(reply).toBeChecked();
  await follower.click();
  await reply.click();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await page.reload();
  await expect(follower).not.toBeChecked();
  await expect(post).toBeChecked();
  await expect(reply).not.toBeChecked();
});
test('the user alias resolves to the public profile and invalid profiles are unavailable', async ({ page }) => {
  await page.goto(fixture.origin + '/user/1');
  await expect(page).toHaveURL(fixture.origin + publicUrl);
  await expect(page.getByRole('heading', { name: new RegExp(fixture.usernames[1]) })).toBeVisible();
  for (const url of ['/profile/public', '/profile/settings']) {
    await page.goto(fixture.origin + url);
    await expect(page.getByRole('heading', { name: 'Profile unavailable' })).toBeVisible();
  }
});

test('public profiles preserve privacy, navigation and responsive themes', async ({ page }) => {
  await request(page, '/fixture/logout', 'POST');
  const editorRequests = [];
  page.on('request', req => { if (req.url().includes('/vendor/tinymce/')) editorRequests.push(req.url()); });
  await page.goto(fixture.origin + publicUrl);
  await expect(page.getByRole('heading', { name: new RegExp(fixture.usernames[1]) })).toBeVisible();
  await expect(main(page).getByRole('region', { name:'Biography', exact:true }).locator('strong')).toHaveText('documentation');
  await expect(main(page)).not.toContainText('user1@example.test');
  expect(editorRequests).toEqual([]);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').evaluate(html => html.classList.contains('dark')) !== (theme === 'dark')) await toggleTheme(page).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  const audit = await new AxeBuilder({ page }).include('main').analyze();
  expect(audit.violations).toEqual([]);
  await page.getByRole('link', { name: 'Posts', exact: true }).click();
  await expect(page).toHaveURL(fixture.origin + publicUrl + '/posts');
  await expect(main(page)).toContainText(/to post on this profile/i);
  await page.reload();
  await expect(main(page)).toContainText(/to post on this profile/i);
});

test('profile settings persist formatted biography, banner and visibility', async ({ page }) => {
  await page.goto(fixture.origin + '/settings/public');
  const biography = page.getByRole('textbox', { name: 'Biography', exact: true });
  await expect(biography).toContainText('documentation');
  await expect(page.getByRole('button', { name: 'Bold', exact: true })).toBeVisible();
  await biography.fill('Updated biography');
  await page.getByRole('switch', { name: 'Email', exact: true }).click();
  const bytes = await require('sharp')({ create: { width: 60, height: 30, channels: 3, background: '#777777' } }).png().toBuffer();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: bytes });
  await expectImageWidth(page.getByRole('img', { name: 'Cover preview' }), 60);
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await page.reload();
  await expect(biography).toHaveText('Updated biography');
  await expect(page.getByRole('switch', { name: 'Email', exact: true })).toBeChecked();
  await page.goto(fixture.origin + publicUrl);
  await expect(main(page).locator('img[src="/api/users/1/banner"]')).toBeVisible();
  await expect(main(page)).toContainText('user1@example.test');
  await page.goto(fixture.origin + '/settings/public');
  await page.getByRole('switch', { name: /public profile/i }).click();
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await request(page, '/fixture/logout', 'POST');
  await page.goto(fixture.origin + publicUrl);
  await expect(page.getByRole('heading', { name: 'Profile unavailable' })).toBeVisible();
  expect((await page.request.get(fixture.origin + '/api/users/1/banner')).status()).toBe(404);
});

test('biography images are uploaded and use a persistent profile image URL', async ({ page }) => {
  await page.goto(fixture.origin + '/settings/public');
  const biography = page.getByRole('textbox', { name: 'Biography', exact: true });
  await biography.click();
  await biography.press('End');
  const insertImage = page.getByRole('button', { name: 'Insert image', exact: true });
  if (await insertImage.isVisible()) await insertImage.click();
  else {
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Insert image', exact: true }).click();
  }
  const dialog = page.getByRole('dialog', { name: 'Insert image' });
  const file = dialog.locator('input[type=file]');
  const submit = dialog.getByRole('button', { name: 'Insert', exact: true });
  await file.setInputFiles({ name: 'vector.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(submit).toBeDisabled();
  await expect(dialog.getByRole('alert')).toHaveText('Choose a JPEG, PNG or WebP image.');
  const bytes = await require('sharp')({ create: { width: 40, height: 20, channels: 3, background: '#a0b0c0' } }).png().toBuffer();
  await file.setInputFiles({ name: 'bio.png', mimeType: 'image/png', buffer: bytes });
  await expectImageWidth(dialog.getByRole('img', { name:'Image preview', exact:true }), 40);
  await dialog.getByRole('textbox', { name: 'Alternative text' }).fill('Design & documentation');
  await submit.click();
  const image = biography.getByRole('img', { name: 'Design & documentation' });
  await expect(image).toHaveAttribute('src', /^\/api\/users\/1\/images\/[a-f0-9]{32}$/);
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await page.reload();
  await expectImageWidth(image, 40);
});

test('an avatar preview renders a selected raster image before saving', async ({ page }) => {
  await page.goto(fixture.origin + '/settings/settings');
  await expect(main(page).getByRole('textbox', { name: 'Username', exact: true })).toHaveValue(fixture.usernames[1]);
  const file = main(page).locator('input[type=file]');
  const bytes = await require('sharp')({ create: { width: 32, height: 32, channels: 3, background: '#777777' } }).png().toBuffer();
  await file.setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: bytes });
  const preview = page.getByRole('img', { name: 'Photo preview' });
  await expectImageWidth(preview, 32);
  await main(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(preview).toHaveCount(0);
});

test('posts and replies use actual backend permissions and text rendering', async ({ page }) => {
  await login(page, 2);
  await request(page, '/api/profile/public', 'GET');
  await request(page, '/api/profile/public', 'PUT', preferences());
  await page.goto(fixture.origin + publicUrl + '/posts');
  await page.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unfollow', exact: true })).toBeVisible();
  await page.locator('textarea').first().fill('<strong>Public message</strong>');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('<strong>Public message</strong>', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('textarea')).toHaveCount(1);
  await login(page, 1);
  await request(page, '/api/profile/public', 'PUT', preferences({ show_activity: true, show_presence: true }));
  await page.reload();
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  await page.getByRole('textbox', { name: 'Reply', exact: true }).fill('Owner response');
  await page.getByRole('button', { name: 'Post', exact: true }).last().click();
  await expect(main(page)).toContainText('Owner response');
  await page.getByRole('link', { name: 'Followers', exact: true }).click();
  await expect(main(page)).toContainText(fixture.usernames[2]);
  await request(page, '/api/profile/public', 'PUT', preferences({ show_activity: false, show_followers: false }));
  await request(page, '/fixture/logout', 'POST');
  expect((await request(page, '/api/users/1/activity')).status).toBe(404);
  expect((await request(page, '/api/users/1/followers')).status).toBe(404);
});

test('last-edited author links to the stable profile URL', async ({ page }) => {
  let user = 1;
  const doc = () => ({ id: 9, slug: 'guide', titles: { en: 'Guide' }, content: { en: '<h2>Reading</h2><p>Documentation.</p>' }, updated_at: '2026-12-02T12:00:00Z', updated_by: user, updated_by_name: user ? fixture.usernames[1] : 'System' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(/\/api\/pages(?:\?.*)?$/, route => route.fulfill({ json: { pages: [doc()], categories: [], page: doc(), homePageSlug: 'guide', reactions: [] } }));
  await page.goto(fixture.origin + '/guide');
  const outline = page.locator('[data-section-scroll]');
  const nicknameUrl = '/profile/1';
  const badge = outline.getByRole('link', { name: fixture.usernames[1] });
  await expect(badge).toHaveAttribute('href', nicknameUrl);
  const box = await badge.boundingBox();
  await badge.click({ position: { x: box.width - 2, y: box.height / 2 } });
  await expect(page).toHaveURL(fixture.origin + nicknameUrl);
  await expect(page.getByRole('main').getByRole('heading', { name: new RegExp(fixture.usernames[1]) })).toBeVisible();
  user = null;
  await page.goto(fixture.origin + '/guide');
  await expect(outline.getByText('System', { exact: true })).toBeVisible();
  await expect(outline.getByRole('link', { name: 'System', exact: true })).toHaveCount(0);
});

test('username cooldown is server-backed and other account fields remain editable', async ({ page }) => {
  const updated = fixture.usernames[1] + 'changed';
  await page.goto(fixture.origin + '/settings/settings');
  const username = page.getByRole('textbox', { name: 'Username', exact: true });
  const name = page.getByRole('textbox', { name: 'Full name', exact: true });
  await username.fill(updated);
  await name.fill('Full Name');
  await save(page).click();
  await expect(username).toBeDisabled();
  await page.reload();
  await expect(username).toHaveValue(updated);
  await expect(username).toBeDisabled();
  await name.fill('Updated Name');
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  expect((await request(page, '/api/profile', 'PUT', { username: fixture.usernames[2], fullName: 'Updated Name', preferredLanguage: 'en' })).status).toBe(409);
});

for (const section of ['settings', 'public']) {
  test(`personal account ${section} form stays readable in both themes`, async ({ page, browserName }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(fixture.origin + '/settings/' + section);
    await expect(save(page)).toBeVisible();
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const theme of ['dark', 'light']) {
        if (await page.locator('html').evaluate(html => html.classList.contains('dark')) !== (theme === 'dark')) await toggleTheme(page).click();
        await expect(toggleTheme(page)).toHaveAccessibleName(theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    }
    for (const theme of ['dark', 'light']) {
      if (await page.locator('html').evaluate(html => html.classList.contains('dark')) !== (theme === 'dark')) await toggleTheme(page).click();
      await expect(toggleTheme(page)).toHaveAccessibleName(theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      await expect.poll(() => page.evaluate(() => {
        const label = document.querySelector('main label');
        if (!label) return false;
        const probe = document.createElement('span');
        probe.style.color = 'var(--foreground)';
        document.body.append(probe);
        const themeColor = getComputedStyle(probe).color;
        probe.remove();
        const card = label.closest('section');
        if (!card) return null;
        const surface = document.createElement('span');
        surface.style.backgroundColor = 'var(--card)';
        document.body.append(surface);
        const matches = getComputedStyle(label).color === themeColor
          && getComputedStyle(card).backgroundColor === getComputedStyle(surface).backgroundColor;
        surface.remove();
        return { matches, dark: document.documentElement.classList.contains('dark') };
      })).toEqual({ matches: true, dark: theme === 'dark' });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const audit = await new AxeBuilder({ page }).include('main').setLegacyMode(browserName === 'firefox').analyze();
      expect(audit.violations).toEqual([]);
    }
  });
}


test('a feed reply stays under the original post after reloading', async ({ page }) => {
  const post = await request(page, '/api/users/1/feed', 'POST', { body: 'Original feed post' });
  expect(post.status).toBe(201);
  await page.goto(fixture.origin + publicUrl + '/posts');
  const thread = page.locator('main li').filter({ hasText: 'Original feed post' });
  await thread.getByRole('button', { name: 'Reply' }).click();
  await thread.getByRole('textbox', { name: 'Reply' }).fill('Reply on the thread');
  const sent = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/users/1/feed');
  await thread.getByRole('button', { name: 'Post', exact: true }).click();
  expect((await sent).postDataJSON().parentId).toBe(post.data.id);
  await expect(thread.getByText('Reply on the thread')).toBeVisible();
  await page.reload();
  await expect(thread.getByText('Reply on the thread')).toBeVisible();
  const { data } = await request(page, '/api/users/1/feed');
  expect(data.total).toBe(1);
  expect(data.posts[0].replies).toHaveLength(1);
});

test('personal time zone overrides the site and can be reset to inherit it', async ({ page }) => {
  await page.route('**/api/config', async route => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({ response, json: { ...config, site: { ...config.site, timeZone: 'America/Guayaquil' } } });
  });
  const post = await request(page, '/api/users/1/feed', 'POST', { body: 'Time zone example' });
  await fixture.query('UPDATE profile_feed SET created_at=? WHERE id=?', ['2026-12-10 12:00:00', post.data.id]);
  await page.goto(fixture.origin + publicUrl + '/posts');
  await expect(main(page).locator('time')).toContainText('7:00 AM');

  await page.goto(fixture.origin + '/settings/settings');
  const zone = page.getByRole('combobox', { name:'Time zone', exact:true });
  await expect(zone).toHaveValue('');
  await zone.selectOption('Asia/Tokyo');
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await page.reload();
  await expect(zone).toHaveValue('Asia/Tokyo');
  await page.goto(fixture.origin + publicUrl + '/posts');
  await expect(main(page).locator('time')).toContainText('9:00 PM');

  await page.goto(fixture.origin + '/settings/settings');
  await zone.selectOption('');
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await page.goto(fixture.origin + publicUrl + '/posts');
  await expect(main(page).locator('time')).toContainText('7:00 AM');
});
