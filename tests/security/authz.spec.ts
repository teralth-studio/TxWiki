import { test, expect } from '../helpers/editor-browser';

test('an author without source or iframe capability cannot use those tools', async ({ page, wiki }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: {
    user: { id: 2, username: 'Writer', role: 'writer', permissions: ['pages.create_edit','admin.view'] }, csrfToken: 'test',
  } }));
  await page.route('**/api/admin/editor/capabilities', route => route.fulfill({ json: {
    capabilities: { sourceCode: false, iframe: false, internalNotes: false }, iframe: { mode: 'allowlist', allowedDomains: [] },
  } }));
  await wiki.edit();

  const menubar = page.getByRole('menubar');
  const menuItem = name => page.getByRole('menuitem', { name, exact: true }).last();
  await menubar.getByRole('menuitem', { name: 'View', exact: true }).click();
  await expect(menuItem('Source code')).toBeDisabled();
  await page.keyboard.press('Escape');

  await menubar.getByRole('menuitem', { name: 'Insert', exact: true }).click();
  await menuItem('Components').click();
  await expect(menuItem('Integrations and embeds')).toHaveCount(0);
  await menuItem('Callouts and helpers').click();
  await expect(menuItem('Hint')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /internal note/i })).toHaveCount(0);
});
