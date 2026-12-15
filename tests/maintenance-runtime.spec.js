import { test, expect } from '@playwright/test';
import express from 'express';
import { publicScripts } from '../scripts/public-scripts.js';
import { wikiDocument, isWikiAsset } from '../scripts/public-frontend.js';
import { createUpdateMaintenance } from '../scripts/updates/update-maintenance.js';

test('maintenance screen uses the new design and updates progress through the existing API', async ({ page }) => {
  await page.addInitScript(()=>localStorage.setItem('txwiki.lang','en'));
  const app = express();
  const maintenance = createUpdateMaintenance({ page: wikiDocument('maintenance'), publicAsset: isWikiAsset });
  maintenance.set('preparing', 1);
  app.use(maintenance.middleware);
  app.use(publicScripts);
  app.get('/api/updates/progress', maintenance.progress);
  app.get('/', (_req, res) => res.send('Ready'));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  try {
    const response = await page.goto(`http://127.0.0.1:${server.address().port}`);
    expect(response.status()).toBe(503);
    await expect(page.getByRole('heading', { name: /maintenance/i })).toBeVisible();
    const progress = page.getByRole('progressbar');
    await expect(progress).toHaveAttribute('value', '1');
    maintenance.set('staging', 56, 34);
    await expect(progress).toHaveAttribute('value', '56');
    maintenance.set('complete',100);
    await expect(page.getByRole('button',{name:'Reload'})).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    maintenance.clear();
  }
});
