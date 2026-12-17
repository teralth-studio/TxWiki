import { expect, type Page } from '@playwright/test';
import { classicMenu, chooseComponent } from './classic-editor';
import { BLOCK_SPECS } from '../../custom/templates/default/src/data/admin/blocks';
import { ADMIN_EN } from '../../custom/templates/default/src/lib/admin/translations';

const editorMenus: Record<string, [string, string[]]> = {
  Preview: ['View', []], 'Source code': ['View', []], 'Focus mode': ['View', []],
  'Import Markdown': ['File', ['Import']], 'Import HTML': ['File', ['Import']],
  'Import ZIP': ['File', ['Import']], 'Import website': ['File', ['Import']],
  'Export Markdown': ['File', []],
  'Accessibility checker': ['Tools', []], 'Check links': ['Tools', []],
  'Special character': ['Insert', []], Emojis: ['Insert', []], Bold: ['Format', []], Undo: ['Edit', []], Redo: ['Edit', []],
};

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
  const menu = editorMenus[name];
  if (menu) return classicMenu(page, menu[0], menu[1],
    name === 'Special character' ? /^Special character/i : name === 'Emojis' ? /^Emojis/ : name);
  const spec = BLOCK_SPECS.find(item => (ADMIN_EN[item.name] || item.name) === name);
  if (!spec) throw new Error(`Unknown editor menu item: ${name}`);
  await chooseComponent(page, ADMIN_EN[spec.family] || spec.family, name);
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

export async function setEditorSource(page: Page, html: string) {
  await clickEditorTool(page, 'Source code');
  const dialog = page.getByRole('dialog', { name: 'Source code' });
  await dialog.getByRole('textbox', { name: 'Source code' }).fill(html);
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(dialog).toBeHidden();
}
