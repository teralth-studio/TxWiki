import { expect, test } from "@playwright/test";
import { BLOCK_SPECS } from "../custom/templates/default/src/data/admin/blocks";
import { ADMIN_EN } from "../custom/templates/default/src/lib/admin/translations";
import { chooseComponent, editablePage } from "./helpers/classic-editor";
import { startWikiEditorServer } from "./helpers/wiki-editor-server";

const english = (value: string) => ADMIN_EN[value] || value;
const blocks = BLOCK_SPECS.filter(spec =>
  !["Formato y herramientas", "Importación y exportación"].includes(spec.family) && !spec.name.startsWith("Callout "));
const families = [...new Set(blocks.map(spec => spec.family))];
const native = new Set(["Párrafo", "Lista con viñetas", "Lista numerada", "Cita", "Divisor",
  ...Array.from({ length: 6 }, (_, index) => "Título H" + (index + 1))]);

for (const family of families) {
  test("classic component catalog: " + family, async ({ page }) => {
    test.setTimeout(90_000);
    const server = await startWikiEditorServer({ persist: true });
    try {
      await page.addInitScript(() => {
        localStorage.setItem("txwiki.lang", "en");
        localStorage.setItem("txwiki.admin.lang", "en");
      });
      await page.goto(server.origin + "/admin/pages/edit/1?space=main");
      const editor = editablePage(page);
      await expect(editor).toBeVisible();
      const members = blocks.filter(spec => spec.family === family);
      for (const spec of members) {
        await test.step(spec.name, async () => {
          await editor.getByText("Documentation.", {exact:true}).click();
          await page.keyboard.press("End");
          await chooseComponent(page, english(family), english(spec.name));
          if (native.has(spec.name)) {
            await expect(page.getByRole("dialog")).toHaveCount(0);
            return;
          }
          const widget = editor.locator("[data-editor-block]").filter({
            has: page.getByRole("button", {name:"Edit component: " + english(spec.name),exact:true}),
          });
          await expect(widget).toHaveCount(1);
          const content = widget.getByRole("textbox", {name:"Content",exact:true}).first();
          if (await content.count()) {
            await content.click();
            await page.keyboard.press("End");
            await page.keyboard.type("Catalog content");
            await expect(content).toContainText("Catalog content");
          }
          await expect(page.getByRole("dialog")).toHaveCount(0);
        });
      }
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
      await page.reload();
      await expect(editor.locator("[data-editor-block]")).toHaveCount(members.filter(spec => !native.has(spec.name)).length);
      await page.goto(server.origin + "/");
      await expect(page.getByRole("article").getByText("Documentation.", { exact: true })).toBeVisible();
      await expect(page.getByRole("article").getByRole("button", {name:/^Edit component/})).toHaveCount(0);
    } finally {
      await server.close();
    }
  });
}

