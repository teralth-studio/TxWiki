import { expect, type Page } from "@playwright/test";

export const editablePage = (page: Page) => page.locator('[data-tinymce-mount][contenteditable="true"]');

export async function waitForClassicEditor(page: Page) {
  const editor = editablePage(page);
  await expect(editor).toBeVisible({ timeout: 15_000 });
  return editor;
}

export async function classicMenu(page: Page, button: string, submenus: string[], item: string | RegExp) {
  const root = page.locator(".admin-classic-toolbar");
  await root.getByRole("menubar").getByRole("menuitem", { name: button, exact: true }).click();
  for (const name of submenus) {
    const submenu = page.getByRole("menuitem", { name, exact: true }).last();
    await expect(submenu).toBeVisible();
    await submenu.click();
  }
  await page.getByRole("menuitem", { name: item, exact: true }).last().click();
}

export async function chooseComponent(page: Page, family: string, name: string) {
  await classicMenu(page, "Insert", ["Components", family], name);
}

