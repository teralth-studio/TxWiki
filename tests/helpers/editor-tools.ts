import { expect, type Page } from '@playwright/test';

export async function openEditorPalette(page: Page) {
  const palette = page.getByRole('dialog', { name: 'Insert block…' });
  if (await palette.isVisible()) return palette;
  const add = page.locator('.wiki-block-insert');
  if (!(await add.isVisible())) {
    const content = page.locator('#editContent');
    await content.locator(':scope > *').first().hover();
  }
  await add.click();
  await expect(palette).toBeVisible();
  return palette;
}

export async function clickEditorTool(page: Page, name: string) {
  const palette = await openEditorPalette(page);
  await palette.getByRole('searchbox').fill(name);
  await palette.getByRole('button', { name, exact: true }).click();
}

export async function closeEditorPalette(page: Page) {
  if (await page.getByRole('dialog', { name: 'Insert block…' }).isVisible()) await page.keyboard.press('Escape');
}

export async function openPagePreview(page: Page) {
  const preview = page.locator('.wiki-editor-preview');
  if (!(await preview.isVisible())) await clickEditorTool(page, 'Preview');
  await expect(preview).toBeVisible();
  return preview;
}
