import {classicMenu, chooseComponent, editablePage, waitForClassicEditor} from "./helpers/classic-editor";
import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { fixturePage, startWikiEditorServer } from "./helpers/wiki-editor-server";

for (const theme of ["light", "dark"]) {
  test("long role settings stop at the footer and display the badge swatch in " + theme, async ({ page, isMobile }) => {
    const server = await startWikiEditorServer();
    try {
      const permissions = Array.from({ length: 35 }, (_, index) => "permission-" + index);
      const roles = [{ roleKey: "administrator", name: "Administrator", color: "#7c8493", permissions, isSystem: true }];
      await page.addInitScript(theme => {
        localStorage.setItem("txwiki.lang", "en");
        localStorage.setItem("txwiki.admin.lang", "en");
        localStorage.setItem("txwiki.theme", theme);
      }, theme);
      await page.route(/\/api\/admin\/roles(?:\?|$)/, route => {
        if (route.request().method() === "PUT") {
          roles.splice(0, roles.length, ...route.request().postDataJSON().roles);
          return route.fulfill({ json: { ok: true } });
        }
        return route.fulfill({ json: { roles } });
      });
      await page.goto(server.origin + "/admin/roles");
      await page.getByRole("button", { name: "Add role", exact: true }).click();
      await page.getByRole("textbox", { name: /^Name/ }).fill("Reviewer");
      const swatch = page.locator('input[type="color"]');
      await swatch.fill("#3274e8");
      const screenshot = await page.locator(".admin-color-swatch").screenshot({ animations: "disabled" });
      const pixels = await sharp(screenshot).removeAlpha().raw().toBuffer();
      let visible = 0;
      for (let offset = 0; offset < pixels.length; offset += 3) {
        if (Math.abs(pixels[offset]! - 50) < 10 && Math.abs(pixels[offset + 1]! - 116) < 10
          && Math.abs(pixels[offset + 2]! - 232) < 10) visible++;
      }
      expect(visible).toBeGreaterThan(pixels.length / 12);

      const pane = page.locator(".admin-main");
      const footer = page.locator(".admin-footer");
      await footer.scrollIntoViewIfNeeded();
      await expect(footer).toBeInViewport();
      const before = await footer.boundingBox();
      expect(await pane.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      await page.evaluate(() => window.scrollTo(0, 10_000));
      if (isMobile) {
        await pane.evaluate(element => element.scrollBy(0, 10_000));
      } else {
        await footer.hover();
        await page.mouse.wheel(0, 10_000);
      }
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await expect.poll(async () => (await footer.boundingBox())?.bottom ?? 0).toBeCloseTo(before?.bottom ?? 0, 0);

      await page.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(page.getByText("Reviewer", { exact: true })).toBeVisible();
      expect(roles.find(role => role.name === "Reviewer")?.color).toBe("#3274e8");
    } finally {
      await server.close();
    }
  });
}

test("the public viewport locks the document while its article can reach the footer",async({page})=>{
  const server=await startWikiEditorServer();
  try {
    await page.route(/\/api\/pages(?:\?|$)/,route=>route.fulfill({json:{
      pages:[fixturePage],categories:[],homePageSlug:"home",
      page:{...fixturePage,content:{en:"<p>Documentation.</p>"+"<p>Long article content.</p>".repeat(45)+"<p>Final paragraph.</p>"}},
    }}));
    await page.goto(server.origin+"/");
    const content=page.locator("#contenido");
    await expect(content.getByText("Final paragraph.",{exact:true})).toBeAttached();
    await content.evaluate(element=>element.scrollTo(0,20_000));
    await expect(content.locator("footer")).toBeInViewport();
    await page.evaluate(()=>window.scrollTo(0,20_000));
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBe(0);
    expect(await content.evaluate(element=>element.scrollTop)).toBeGreaterThan(0);
  } finally {await server.close();}
});


test("native TinyMCE lists support nesting and stay separate from the next paragraph", async ({page}) => {
  const server=await startWikiEditorServer({persist:true});
  try {
    await page.addInitScript(()=>localStorage.setItem("txwiki.admin.lang","en"));
    await page.goto(server.origin+"/admin/pages/edit/1?space=main");
    const editor=editablePage(page);
    await editor.fill("Parent");
    await editor.press("End");
    await chooseComponent(page,"Text and structure","Bulleted list");
    await editor.press("Enter");
    await page.keyboard.insertText("Child");
    await editor.press("Tab");
    await expect(editor.locator("ul ul li")).toHaveText("Child");
    await editor.press("Shift+Tab");
    await expect(editor.locator("ul > li").last()).toHaveText("Child");
    await editor.press("Enter");
    await editor.press("Enter");
    await page.keyboard.insertText("After list");
    await expect(editor.locator("p").last()).toHaveText("After list");
  } finally {await server.close();}
});

test("Markdown remains available in the File menu and preview uses the edited document", async ({page})=>{
  const server=await startWikiEditorServer({persist:true});
  try {
    await page.addInitScript(()=>localStorage.setItem("txwiki.admin.lang","en"));
    await page.goto(server.origin+"/admin/pages/edit/1?space=main");
    await waitForClassicEditor(page);
    await classicMenu(page,"File",["Import"],"Import Markdown");
    const form=page.getByRole("region",{name:"Import Markdown"});
    await form.locator('input[type="file"]').setInputFiles({name:"guide.md",mimeType:"text/markdown",buffer:Buffer.from("## Imported section\n\nImported text")});
    await form.getByRole("button",{name:"Import",exact:true}).click();
    await expect(editablePage(page).getByRole("heading",{name:"Imported section"})).toBeVisible();
    await classicMenu(page,"View",[],"Preview");
    await expect(page.getByRole("dialog").getByText("Imported text",{exact:true})).toBeVisible();
  } finally {await server.close();}
});

