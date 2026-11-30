import { test, expect } from '@playwright/test';
import express from 'express';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.join(process.cwd(), 'playwright.config.js'));
const { publicScripts, sendStandaloneUpdaterHtml } = require(path.join(process.cwd(), 'scripts', 'public-scripts.js'));
let server;
let origin;

test.beforeAll(async () => {
  const app = express();
  app.get('/', (req, res) => res.send('<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body><main id="updates"></main></body></html>'));
  app.get('/admin/updates', (req, res) => res.send('<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body><nav id="adminNavigation">Administration menu</nav><main id="updates"></main></body></html>'));
  app.get('/admin/updates/progress', sendStandaloneUpdaterHtml());
  app.use(express.static(path.join(process.cwd(), 'public')));
  app.use(publicScripts);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function prepareUpdatePage(page, latest) {
  await page.goto(origin);
  await page.addScriptTag({ url: `${origin}/pagination.js` });
  await page.addScriptTag({ url: `${origin}/admin-updates.js` });
  await page.evaluate(async (releaseOverview) => {
    const calls = [];
    window.updateCalls = calls;
    window.api = async (url) => {
      calls.push(url);
      if (url === '/api/admin/updates')
        return { currentVersion: '1.2.0', configured: true, updates: [] };
      if (url === '/api/admin/updates/latest') return releaseOverview;
      if (url === '/api/admin/updates/validation-progress')
        return window.validationStatus || { active: false, progress: 45, stage: 'verified', phase: 'verification', phaseProgress: 100 };
      if (url === '/api/admin/updates/automatic/validate')
        return window.validationPending || { token: 'validated-token' };
      if (url === '/api/admin/updates/install') return { ok: true };
      throw new Error(`Unexpected request: ${url}`);
    };
    window.TxDialog = { fire: async (options) => {
      window.confirmationOptions = options;
      return window.confirmationResult;
    } };
    window.TeralthMaintenance = {
      enter() { document.body.dataset.maintenanceEntered = 'true'; },
      setProgress() {},
    };
    window.backupNavigation = '';
    window.TeralthAdminUpdates.render(document.getElementById('updates'), {
      api: window.api,
      t: (_spanish, english) => english,
      esc: (value) => String(value).replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      })[char]),
      showError: (_root, error) => { throw error; },
      csrf: 'test-token',
      canManageBackups: true,
      navigate: async (tab) => { window.backupNavigation = tab; },
    });
  }, latest);
}

test('updates page shows an official release and supports automatic and manual updates', async ({ page }) => {
  await prepareUpdatePage(page, {
    currentVersion: '1.2.0',
    latestVersion: '1.4.0',
    releaseTag: 'v1.4.0',
    available: true,
    versionsBehind: 2,
    assetAvailable: true,
  });

  await expect(page.locator('#updateReleaseStatus')).toContainText('2 versions behind');
  await expect(page.locator('#updateVersionBadge')).toHaveClass(/is-available/);
  await expect(page.locator('#applyAutomaticUpdate')).toBeEnabled();
  await expect(page.locator('#siteUpdateFile')).toBeVisible();
  await expect(page.locator('#siteUpdateFile')).toHaveAttribute('data-max-size', '67108864');
  await expect(page.locator('#applySiteUpdate')).toContainText('Update manually');

  await page.evaluate(() => { window.confirmationResult = { isDenied: true, isConfirmed: false }; });
  await page.locator('#applyAutomaticUpdate').click();
  await expect.poll(() => page.evaluate(() => window.backupNavigation)).toBe('backups');
  await expect(page.locator('#applyAutomaticUpdate')).toBeEnabled();

  await page.evaluate(() => { window.confirmationResult = { isDenied: false, isConfirmed: true }; });
  await page.locator('#applyAutomaticUpdate').click();
  await expect(page.locator('body')).toHaveAttribute('data-maintenance-entered', 'true');
  expect(await page.evaluate(() => window.updateCalls)).toContain('/api/admin/updates/automatic/validate');
  expect(await page.evaluate(() => window.updateCalls)).toContain('/api/admin/updates/install');
});

test('updates page keeps manual installation available when no newer release exists', async ({ page }) => {
  await prepareUpdatePage(page, {
    currentVersion: '1.4.0',
    latestVersion: '1.4.0',
    releaseTag: 'v1.4.0',
    available: false,
    versionsBehind: 0,
    assetAvailable: true,
  });

  await expect(page.locator('#updateReleaseStatus')).toContainText('You are on the latest system version');
  await expect(page.locator('#applyAutomaticUpdate')).toBeDisabled();
  await expect(page.locator('#siteUpdateFile')).toBeVisible();
  await expect(page.locator('#applySiteUpdate')).toBeEnabled();
});

async function prepareAdminUpdatePage(page, progressStatus = {
  active: false,
  progress: 0,
  stage: 'idle',
  phase: 'preparation',
  phaseProgress: 0,
}) {
  await page.addInitScript(() => {
    window.TeralthMaintenance = {
      enter() { document.body.dataset.maintenanceEntered = 'true'; },
      setProgress() {},
    };
  });
  await page.route('**/api/auth/me', route => route.fulfill({
    json: {
      user: { username: 'Admin', role: 'administrator', permissions: ['updates.install'] },
      csrfToken: 'test-token',
    },
  }));
  await page.route('**/api/admin/updates/latest', route => route.fulfill({
    json: { currentVersion: '1.2.0', latestVersion: '1.4.0', available: true, versionsBehind: 2, assetAvailable: true },
  }));
  await page.route('**/api/admin/updates', route => route.fulfill({
    json: { currentVersion: '1.2.0', configured: true, updates: [] },
  }));
  await page.route('**/api/admin/updates/validation-progress', route => route.fulfill({
    json: { active: false, progress: 0, stage: 'idle', phase: 'preparation', phaseProgress: 0 },
  }));
  await page.route('**/api/updates/progress', route => route.fulfill({ json: progressStatus }));
  await page.goto(`${origin}/admin/updates`);
  await page.addScriptTag({ url: `${origin}/pagination.js` });
  await page.addScriptTag({ url: `${origin}/admin-updates.js` });
  await page.evaluate(() => {
    const t = (_spanish, english) => english;
    window.TxDialog = { fire: async () => ({ isConfirmed: true }) };
    const api = async (url, options = {}) => {
      const response = await fetch(url, options);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Update request failed');
      return result;
    };
    window.TeralthAdminUpdates.render(document.getElementById('updates'), {
      api,
      t,
      esc: value => String(value),
      showError: (_root, error) => { throw error; },
      csrf: 'test-token',
      canManageBackups: true,
      startSeparateUpdate: update => window.TeralthAdminUpdates.openProgressPage({ ...update, t }),
    });
  });
}

test('the admin keeps its sidebar until an update is confirmed, then opens the separate progress page', async ({ page }) => {
  let installs = 0;
  await page.route('**/api/admin/updates/automatic/validate', route => route.fulfill({ json: { token: 'validated-token' } }));
  await page.route('**/api/admin/updates/install', route => {
    installs++;
    return route.fulfill({ json: { ok: true } });
  });
  await prepareAdminUpdatePage(page, {
    active: true,
    progress: 72,
    stage: 'migrations',
    phase: 'installation',
    phaseProgress: 55,
  });

  await expect(page.locator('#adminNavigation')).toBeVisible();
  await expect(page.locator('#updateReleaseStatus')).toContainText('2 versions behind');
  await expect(page.locator('.standalone-updater-shell')).toHaveCount(0);
  await page.locator('#applyAutomaticUpdate').click();
  await expect(page).toHaveURL(/\/admin\/updates\/progress\?transfer=/);
  await expect(page.locator('.standalone-updater-shell')).toBeVisible();
  await expect(page.locator('#adminNavigation')).toHaveCount(0);
  await expect(page.locator('body')).toHaveClass(/is-updating/);
  await expect(page.locator('.update-phase-list > li')).toHaveCount(4);
  await expect(page.locator('#updateValidationBar')).toBeVisible();
  await expect(page.locator('#updateValidationPercent')).toHaveText('72%');
  await expect(page.locator('#updateValidationStage')).toHaveText('Applying database changes…');
  await expect(page.locator('[data-update-phase="installation"] [role="progressbar"]')).toHaveAttribute('aria-valuenow', '55');
  await expect.poll(() => installs).toBe(1);
});

test('a manually selected package is carried to the separate update page', async ({ page }) => {
  let uploadedPackage = '';
  let installs = 0;
  await page.route('**/api/admin/updates/validate', route => {
    uploadedPackage = route.request().postData() || '';
    return route.fulfill({ json: { token: 'validated-token' } });
  });
  await page.route('**/api/admin/updates/install', route => {
    installs++;
    return route.fulfill({ json: { ok: true } });
  });
  await prepareAdminUpdatePage(page);

  await expect(page.locator('#updateReleaseStatus')).toContainText('2 versions behind');
  await expect(page.locator('#applySiteUpdate')).toBeEnabled();
  await page.locator('#siteUpdateFile').setInputFiles({
    name: 'signed-update.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('signed update package'),
  });
  await page.locator('#applySiteUpdate').click();
  await expect(page).toHaveURL(/\/admin\/updates\/progress\?transfer=/);
  await expect(page.locator('#updateValidation')).toBeVisible();
  await expect.poll(() => uploadedPackage).toContain('signed-update.zip');
  await expect.poll(() => installs).toBe(1);
});

test('update progress places phase cards left of the overall ring and tracks each phase', async ({ page }) => {
  await prepareUpdatePage(page, {
    currentVersion: '1.2.0',
    latestVersion: '1.4.0',
    releaseTag: 'v1.4.0',
    available: true,
    versionsBehind: 2,
    assetAvailable: true,
  });
  await page.evaluate(() => {
    window.validationStatus = { active: true, progress: 34, stage: 'preflight', phase: 'verification', phaseProgress: 65 };
    window.validationPending = new Promise((resolve) => { window.finishUpdateValidation = () => resolve({ token: 'validated-token' }); });
  });
  await expect(page.locator('.update-phase-list > li')).toHaveCount(4);
  await expect(page.locator('.update-phase-list [role="progressbar"]')).toHaveCount(4);
  await page.evaluate(() => { window.confirmationResult = { isDenied: false, isConfirmed: true }; });
  await page.locator('#applyAutomaticUpdate').click();
  await expect(page.locator('#updateValidation')).toBeVisible();
  const phaseCards = await page.locator('.update-phase-list').boundingBox();
  const overallRing = await page.locator('#updateValidationBar').boundingBox();
  expect(phaseCards.x + phaseCards.width).toBeLessThan(overallRing.x);
  await expect(page.locator('[data-update-phase="verification"] [role="progressbar"]')).toHaveAttribute('aria-valuenow', '65');
  await expect(page.locator('[data-update-phase="preparation"] [role="progressbar"]')).toHaveAttribute('aria-valuenow', '100');
  await expect(page.locator('[data-update-phase="installation"] [role="progressbar"]')).toHaveAttribute('aria-valuenow', '0');

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileCards = await page.locator('.update-phase-list').boundingBox();
  const mobileRing = await page.locator('#updateValidationBar').boundingBox();
  expect(mobileCards.y + mobileCards.height).toBeLessThanOrEqual(mobileRing.y);
  await page.evaluate(() => window.finishUpdateValidation());
  await expect(page.locator('body')).toHaveAttribute('data-maintenance-entered', 'true');
});

test('photo and general-file controls use their respective FlyonUI presets and preserve FormData', async ({ page }) => {
  await page.goto(origin);
  await page.setContent(`
    <html lang="en"><body><form id="uploads">
      <input id="avatar" name="avatar" type="file" accept="image/png,image/jpeg">
      <input id="documents" name="documents" type="file" accept=".pdf,.md" data-max-size="4" multiple>
      <input id="imageDocuments" name="imageDocuments" type="file" accept="image/*,.pdf">
    </form></body></html>
  `);
  await page.addScriptTag({ url: `${origin}/file-upload.js` });

  const avatar = page.locator('#avatar');
  await expect(page.locator('.tx-photo-upload')).toHaveCount(1);
  await expect(page.locator('.tx-file-upload')).toHaveCount(2);
  await expect(page.locator('.tx-photo-upload')).toContainText('Upload photo');
  await expect(page.locator('.tx-photo-upload').getByRole('button', { name: 'Delete photo' })).toBeHidden();
  await avatar.setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from('image bytes'),
  });
  await expect(page.locator('.tx-photo-upload img')).toBeVisible();
  await expect(page.locator('.tx-photo-upload').getByRole('button', { name: 'Delete photo' })).toBeVisible();
  expect(await page.locator('#uploads').evaluate(form => new FormData(form).get('avatar').name)).toBe('avatar.png');

  await page.locator('#documents').setInputFiles([
    { name: 'guide.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pdf') },
    { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('markdown') },
  ]);
  await expect(page.locator('#documents').locator('..')).toContainText('guide.pdf');
  await expect(page.locator('#documents').locator('..')).toContainText('notes.md');
  await expect(page.locator('#documents').locator('..').locator('[role="progressbar"]')).toHaveCount(2);
  const oversizedCard = page.locator('.tx-file-upload-card.is-invalid');
  await expect(oversizedCard).toContainText('notes.md');
  await expect(oversizedCard).toContainText('File exceeds size limit.');
  await expect(oversizedCard.locator('[role="alert"]')).toBeVisible();
  await expect(oversizedCard.locator('[role="progressbar"]')).toHaveAttribute('aria-valuenow', '0');
  await expect(oversizedCard.locator('.tx-file-upload-progress-value')).toHaveText('0%');
  expect(await page.locator('#uploads').evaluate(form => new FormData(form).getAll('documents').map(file => file.name)))
    .toEqual(['guide.pdf', 'notes.md']);

  await page.evaluate(() => { document.documentElement.lang = 'es'; });
  await expect(page.locator('.tx-photo-upload button').first()).toContainText('Subir foto');
  await expect(page.locator('.tx-file-upload').first()).toContainText('Examinar');
  await page.locator('.tx-photo-upload button').last().click();
  await expect(page.locator('.tx-photo-upload img')).toBeHidden();
  await expect(page.locator('.tx-photo-upload').getByRole('button', { name: 'Delete photo' })).toBeHidden();
  expect(await page.locator('#avatar').inputValue()).toBe('');
});

test('pagination controls use the active theme accent in light and dark modes', async ({ page }) => {
  await page.goto(origin);
  await page.addScriptTag({ url: `${origin}/pagination.js` });

  for (const theme of ['dark', 'light']) {
    const colors = await page.evaluate(async (activeTheme) => {
      document.body.classList.toggle('light', activeTheme === 'light');
      const nav = document.createElement('nav');
      document.body.append(nav);
      window.TxPagination.render(nav, 2, 4, 'data-file-page', {
        previous: 'Previous',
        next: 'Next',
        page: 'Page',
      });
      const next = nav.querySelector('.btn-primary:not(.btn-outline)[data-file-page="3"]');
      const reference = document.createElement('span');
      reference.style.backgroundColor = 'var(--accent)';
      document.body.append(reference);
      const result = {
        nextBackground: getComputedStyle(next).backgroundColor,
        accentBackground: getComputedStyle(reference).backgroundColor,
        activeBackground: getComputedStyle(nav.querySelector('[aria-current="page"]')).backgroundColor,
      };
      nav.remove();
      reference.remove();
      return result;
    }, theme);
    expect(colors.nextBackground).toBe(colors.accentBackground);
    expect(colors.activeBackground).not.toBe('rgba(0, 0, 0, 0)');
  }
});
