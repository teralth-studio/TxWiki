import { test, expect } from '@playwright/test';
const { startPasskeyServer } = require('./helpers/passkey-server.cjs');

let fixture;
test.beforeAll(async () => { fixture = await startPasskeyServer(); });
test.afterAll(async () => { await fixture?.close(); });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { document.cookie = 'teralth_cookie_consent=accepted; path=/'; localStorage.setItem('txwiki.theme', 'dark'); localStorage.setItem('txwiki.lang', 'en'); });
});
async function request(page, url, method = 'GET', body) {
  return page.evaluate(async ({ url, method, body }) => {
    const me = await (await fetch('/api/auth/me')).json();
    const result = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrfToken }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: result.status, data: await result.json() };
  }, { url, method, body });
}

test('profile passkey controls adapt to themes/mobile and cancel without creating or deleting keys', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fixture.origin + '/login');
  await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
  await request(page, '/fixture/session/1', 'POST');
  await page.goto(fixture.origin + '/settings/security');
  const section = page.getByRole('region', { name: 'Passkeys', exact: true });
  await expect(section.getByRole('heading', { name: 'Passkeys', exact: true })).toBeVisible();
  await expect(section).toContainText(/password and external provider sign-ins/i);
  const dialog = page.getByRole('dialog');
  const supported = await page.evaluate(() => Boolean(window.PublicKeyCredential?.parseCreationOptionsFromJSON));
  if (supported) {
    await section.getByRole('button', { name: 'Add passkey', exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Continue|Register passkey|Delete/ })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(section.getByRole('button', { name: 'Add passkey', exact: true })).toBeEnabled();
  } else {
    await expect(section.getByRole('button', { name: 'Add passkey', exact: true })).toBeDisabled();
    await expect(section.getByRole('status').filter({ hasText: /browser or device/i })).toBeVisible();
  }
  expect((await request(page, '/api/profile/passkeys')).data.passkeys).toEqual([]);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: /Switch to .* theme/ }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: test.info().outputPath(`passkeys-${width}.png`), fullPage: true });
  }
});

test('login exposes passkey sign-in and rejects a forged assertion', async ({ page }) => {
  await page.goto(fixture.origin + '/login');
  await expect(page.getByRole('button', { name: 'Sign in with a passkey', exact: true })).toBeVisible();
  expect((await request(page, '/api/auth/passkeys/options', 'POST', {})).data.userVerification).toBe('required');
  expect((await request(page, '/api/auth/passkeys/verify', 'POST', { response: { id: 'Zm9yZ2Vk', type: 'public-key', response: {} } })).status).toBe(400);
  const me = await request(page, '/api/auth/me');
  expect(me.data.user).toBeNull();
});

test('real signed WebAuthn enrollment and login bypass only the extra TOTP step', async ({ page, browserName }) => {
  await page.goto(fixture.origin + '/login');
  await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
  if (browserName !== 'chromium') {
    // Chromium exposes a virtual authenticator. Other engines still exercise the real verifier's rejection path.
    await request(page, '/fixture/session/1', 'POST');
    await request(page, '/api/profile/passkeys/register/options', 'POST', { password: fixture.password });
    expect((await request(page, '/api/profile/passkeys/register/verify', 'POST', { name: 'Forged', response: { id: 'Zm9yZ2Vk', type: 'public-key', response: { clientDataJSON: '', attestationObject: '' } } })).status).toBe(400);
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await request(page, '/fixture/session/1', 'POST');
  await page.goto(fixture.origin + '/settings/security');
  await page.getByRole('button', { name: 'Add passkey', exact: true }).click();
  await page.getByRole('textbox', { name: 'Passkey name' }).fill('My test passkey');
  await page.getByRole('dialog').getByRole('button', { name: 'Continue', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=password]').fill(fixture.password);
  await dialog.getByRole('button', { name: /Continue|Register passkey|Delete/ }).click();
  await expect(page.getByRole('region', { name: 'Passkeys', exact: true })).toContainText('My test passkey');
  await expect(page.getByRole('button', { name: /Turn off 2FA/ })).toBeVisible();
  await request(page, '/fixture/logout', 'POST');
  await page.goto(fixture.origin + '/login');
  const options = (await request(page, '/api/auth/passkeys/options', 'POST', {})).data;
  const tampered = await page.evaluate(async options => {
    const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    const encode = value => btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const credential = await navigator.credentials.get({ publicKey: { ...options, challenge: decode(options.challenge) } });
    const signature = new Uint8Array(credential.response.signature); signature[signature.length - 1] ^= 1;
    return { id: credential.id, rawId: encode(credential.rawId), type: credential.type, clientExtensionResults: {}, response: { clientDataJSON: encode(credential.response.clientDataJSON), authenticatorData: encode(credential.response.authenticatorData), signature: encode(signature), userHandle: encode(credential.response.userHandle) } };
  }, options);
  expect((await request(page, '/api/auth/passkeys/verify', 'POST', { response: tampered })).status).toBe(400);
  expect((await request(page, '/api/auth/me')).data.user).toBeNull();
  await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
  await expect(page).toHaveURL(fixture.origin + '/');
  const state = (await request(page, '/fixture/state')).data;
  expect(state.user.id).toBe(1); expect(state.user.twoFactorEnabled).toBe(true);
  expect(state.pendingTwoFactor).toBe(false); expect(state.passkeyId).toBeTruthy();
  await page.goto(fixture.origin + '/settings/security');
  await page.getByRole('button', { name: 'Delete My test passkey' }).click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Passkeys', exact: true })).toContainText('My test passkey');
  await page.getByRole('button', { name: 'Delete My test passkey' }).click();
  await dialog.locator('input[type=password]').fill(fixture.password);
  await dialog.getByRole('button', { name: /Continue|Register passkey|Delete/ }).click();
  await expect(page.getByRole('region', { name: 'Passkeys', exact: true })).toContainText(/no passkeys/i);
});
