import { test, expect } from '@playwright/test';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const loadModule = createRequire(path.join(process.cwd(), 'playwright.config.js'));
const session = loadModule('express-session'), helmet = loadModule('helmet');
const { SqlitePool } = loadModule('./scripts/database');
const SessionStore = loadModule('./scripts/sqlite-session-store');
const { ANONYMOUS_SESSION_MS, persistAuthenticatedSession, refreshAuthenticatedSession } = loadModule('./scripts/session-security');
let server, origin, pool, store, directory;

test.beforeAll(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-browser-session-'));
  pool = new SqlitePool(path.join(directory, 'session.sqlite'));
  store = new SessionStore(pool); await store.onReady();
  const app = express();
  app.use(express.json());
  // Use the production policy, not a permissive fixture copy.
  const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n');
  const start = source.indexOf('app.use(\n  helmet({');
  const end = source.indexOf("\napp.use((req, res, next) => {\n  res.setHeader('Permissions-Policy'", start);
  if (start < 0 || end < 0) throw new Error('Production security policy not found');
  vm.runInNewContext(source.slice(start, end), { app, helmet, editorContent: loadModule('./scripts/editor-content') });
  app.use(session({ name: 'teralth.sid', store, secret: 'browser-test-secret-not-used-in-production',
    resave: false, saveUninitialized: false, rolling: true,
    cookie: { httpOnly: true, sameSite: 'strict', maxAge: ANONYMOUS_SESSION_MS } }));
  app.use(refreshAuthenticatedSession);
  app.post('/login', (req, res) => req.session.regenerate(error => {
    if (error) return res.sendStatus(500);
    req.session.user = { id: 1 };
    req.session.rememberMe = req.body?.rememberMe === true;
    persistAuthenticatedSession(req.session);
    res.json({ ok: true });
  }));
  app.post('/logout', (req, res) => req.session.destroy(error => error ? res.sendStatus(500) : res.clearCookie('teralth.sid').sendStatus(204)));
  app.get('/private', (req, res) => res.status(req.session.user ? 200 : 401).json({ signedIn: !!req.session.user }));
  app.get('/', (req, res) => res.type('html').send('<!doctype html><title>Session test</title><main>Session test</main>'));
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  store?.close(); await pool?.end(); if (directory) fs.rmSync(directory, { recursive: true, force: true });
});

test('remembered authentication survives a new browser context and ends on logout or cookie deletion', async ({ browser }) => {
  let context = await browser.newContext();
  try {
    let page = await context.newPage();
    await page.goto(origin);
    const loginResponse = page.waitForResponse(response => response.url() === origin + '/login');
    expect(await page.evaluate(async () => (await fetch('/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rememberMe: true }),
    })).status)).toBe(200);
    // Assert the wire attribute: WebKit's cookie inspection can report None on HTTP fixtures.
    expect(await (await loginResponse).headerValue('set-cookie')).toMatch(/SameSite=Strict/i);
    const cookie = (await context.cookies()).find(cookie => cookie.name === 'teralth.sid');
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.expires).toBeGreaterThan(Date.now() / 1000 + 399 * 86400);
    const state = await context.storageState();
    await context.close(); context = await browser.newContext({ storageState: state });
    page = await context.newPage();
    expect((await page.goto(origin + '/private')).status()).toBe(200);
    const [rows] = await pool.execute('SELECT expires,data FROM sessions');
    const persistentExpiryThreshold = Date.now() + 399 * 86400 * 1000;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.expires > persistentExpiryThreshold)).toBe(true);
    expect(rows.every(row => JSON.parse(row.data).rememberMe === true)).toBe(true);
    expect((await context.request.post(origin + '/logout')).status()).toBe(204);
    expect((await page.goto(origin + '/private')).status()).toBe(401);
    // A copied old cookie must also stop working after logout.
    const old = await browser.newContext({ storageState: state });
    try { expect((await old.request.get(origin + '/private')).status()).toBe(401); } finally { await old.close(); }
    await context.request.post(origin + '/login');
    await context.clearCookies();
    expect((await page.goto(origin + '/private')).status()).toBe(401);
  } finally { await context.close(); }
});

test('production CSP permits Cloudflare analytics while blocking unrelated scripts and inline handlers', async ({ page }) => {
  let beaconRequests = 0;
  await page.route('https://static.cloudflareinsights.com/**', route => route.fulfill({ contentType: 'application/javascript', body: 'window.testBeaconLoaded=true;' }));
  await page.route('https://cloudflareinsights.com/**', route => { beaconRequests++; return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: 'ok' }); });
  const response = await page.goto(origin);
  const csp = response.headers()['content-security-policy'];
  expect(csp).not.toContain("'unsafe-eval'"); expect(csp).toContain("script-src-attr 'none'");
  await page.evaluate(() => {
    window.testViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.testViolations.push(event.blockedURI));
    const script = document.createElement('script');
    script.src = 'https://static.cloudflareinsights.com/beacon.min.js/version-test'; document.head.append(script);
  });
  await expect.poll(() => page.evaluate(() => window.testBeaconLoaded)).toBe(true);
  await page.evaluate(() => fetch('https://cloudflareinsights.com/cdn-cgi/rum', { method: 'POST', body: 'dummy' }));
  expect(beaconRequests).toBe(1);
  await page.evaluate(() => {
    const script = document.createElement('script'); script.src = 'https://untrusted.invalid/bad.js'; document.head.append(script);
    const button = document.createElement('button'); button.setAttribute('onclick', 'window.testInlineExecuted=true'); document.body.append(button); button.click();
  });
  await expect.poll(() => page.evaluate(() => window.testViolations.some(uri => uri.startsWith('https://untrusted.invalid')))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.testViolations.includes('inline'))).toBe(true);
  expect(await page.evaluate(() => !!window.testInlineExecuted)).toBe(false);
});
