import { expect, test } from "@playwright/test";
import { chooseComponent, editablePage, waitForClassicEditor } from "./helpers/classic-editor";
import { fixturePage, startWikiEditorServer } from "./helpers/wiki-editor-server";

test("existing nested components survive editing a child in the classic editor", async ({ page }) => {
  const server = await startWikiEditorServer({ persist: true });
  try {
    await page.addInitScript(() => {
      localStorage.setItem("txwiki.admin.lang", "en");
      localStorage.setItem("txwiki.lang", "en");
    });
    const block = (name: string, values: Record<string,string>, body = "") =>
      '<div data-tx-block="' + JSON.stringify([name, values]).replaceAll('"', '&quot;') + '">' + body + '</div>';
    const content = '<p>Ordinary text</p>' + block("Tabs", { Elementos: "npm\nbun", Textos: '{"1":"Bun only"}' },
      '<div data-tx-slot="0">' + block("Columnas", {}, '<div data-tx-slot="1">' +
        block("Bloque de código", { Contenido: "npm install txwiki" }, '<div data-tx-slot="body">' +
          block("Párrafo", { Contenido: "Code annotation" }) + '</div>') + '</div>') + '</div>');
    await page.route(/\/api\/admin\/pages\/home(?:\?|$)/, route => route.request().method() === "GET"
      ? route.fulfill({ json: { page: { ...fixturePage, content: { en: content } } } }) : route.continue());
    await page.goto(server.origin + "/admin/pages/edit/1?space=main");
    const editor = await waitForClassicEditor(page);
    await expect(editor.getByText("Ordinary text")).toBeVisible();
    const code=editor.locator('[data-editor-block="Bloque de código"]');
    await code.locator("pre").getByRole("textbox", { name: "Content", exact: true }).fill("npm install txwiki-next");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
    await page.goto(server.origin + "/");
    const article = page.getByRole("article");
    await expect(article.locator("pre")).toContainText("npm install txwiki-next");
    await expect(article.getByText("Code annotation")).toBeVisible();
    await article.getByRole("tab", { name: "bun" }).click();
    await expect(article.getByText("Bun only")).toBeVisible();
    await expect(article.getByRole("button", { name: /^Edit component/ })).toHaveCount(0);
  } finally {
    await server.close();
  }
});

test("classic editor has one writing surface and formats text with the TinyMCE toolbar", async ({ page }) => {
  const server = await startWikiEditorServer({ persist: true });
  try {
    await page.addInitScript(() => localStorage.setItem("txwiki.admin.lang", "en"));
    await page.goto(server.origin + "/admin/pages/edit/1?space=main");
    const editor = editablePage(page);
    await expect(editor).toHaveCount(1);
    await expect(page.locator(".admin-classic-toolbar").getByRole("menuitem", { name: "File", exact: true })).toBeVisible();
    await expect(page.locator(".admin-classic-toolbar").getByRole("menuitem", { name: "Insert", exact: true })).toBeVisible();
    await editor.fill("Plain text");
    await editor.press("End");
    await editor.press("/");
    await expect(editor).toHaveText("Plain text/");
    await expect(page.locator(".admin-insertion, .admin-insert-menu")).toHaveCount(0);
    await expect(editor.getByRole("button", { name: /^Edit component/ })).toHaveCount(0);
    await editor.press("Home");
    await editor.press("Shift+End");
    const bold=page.getByRole("button", { name: /^Bold/ });
    if (!(await bold.isVisible())) {
      await page.getByRole("button", { name: "Reveal or hide additional toolbar items" }).click();
    }
    await bold.click();
    await expect(editor.locator("strong")).toHaveText("Plain text/");
    await editor.press("End");
    await chooseComponent(page, "Callouts and helpers", "Hint");
    await expect(editor.getByRole("button", { name: "Edit component: Hint" })).toBeVisible();
    const hint=editor.locator('[data-editor-block="Aviso"]');
    await hint.getByRole("textbox",{name:"Title",exact:true}).fill("Classic note");
    await hint.getByRole("textbox",{name:"Content",exact:true}).fill("The toolbar inserted this component.");
    await hint.getByRole("button", { name: "Edit component: Hint" }).click();
    const dialog=page.getByRole("dialog");
    await expect(dialog.getByRole("textbox",{name:/Title|Content/})).toHaveCount(0);
    await dialog.getByRole("combobox",{name:"Icon",exact:true}).selectOption("success");
    await dialog.getByRole("button",{name:"Save",exact:true}).click();
    await expect(hint.getByRole("textbox",{name:"Content"})).toHaveText("The toolbar inserted this component.");
    await expect(hint.locator(".lucide-circle-check")).toHaveCount(1);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Edit component: Hint" })).toHaveCount(1);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Edit component: Hint" })).toHaveCount(1);
  } finally {
    await server.close();
  }
});

test("attachment is uploaded from its component without opening a settings dialog", async ({page})=>{
  const server=await startWikiEditorServer({persist:true});
  try {
    await page.addInitScript(()=>localStorage.setItem("txwiki.admin.lang","en"));
    await page.route("**/api/admin/editor/attachments",route=>route.fulfill({json:{
      url:"/attachments/0123456789abcdef0123456789abcdef",name:"outline.txt",size:15,
    }}));
    await page.goto(server.origin+"/admin/pages/edit/1?space=main");
    const editor=await waitForClassicEditor(page);
    await chooseComponent(page,"Media and files","Attachment");
    const attachment=editor.locator('[data-editor-block="Adjunto"]');
    const upload=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/admin/editor/attachments" && response.request().method()==="POST");
    await attachment.locator('input[type="file"]').setInputFiles({
      name:"outline.txt",mimeType:"text/plain",buffer:Buffer.from("Sample outline."),
    });
    expect((await upload).ok()).toBe(true);
    await expect(attachment.getByText("outline.txt",{exact:true})).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }finally{await server.close();}
});

test("FAQ questions and answers are edited in the component and save once after blur", async ({page})=>{
  const server=await startWikiEditorServer({persist:true});
  try {
    await page.addInitScript(()=>{localStorage.setItem("txwiki.admin.lang","en");localStorage.setItem("txwiki.lang","en");});
    await page.goto(server.origin+"/admin/pages/edit/1?space=main");
    const editor=editablePage(page);
    await expect(editor).toBeVisible();
    await chooseComponent(page,"Text and structure","Accordion");
    const faq=editor.locator('[data-editor-block="Acordeón"]');
    await faq.getByRole("textbox",{name:"Question",exact:true}).fill("First question");
    const first=faq.getByRole("textbox",{name:"Content",exact:true}).first();
    await first.click();
    await page.keyboard.type("First answer");
    await page.keyboard.press("Enter");
    await page.keyboard.type("More about the first answer");
    await expect.poll(()=>first.innerText()).toBe("First answer\nMore about the first answer");
    await faq.getByRole("button",{name:/Add question/}).click();
    await expect.poll(()=>first.innerText()).toBe("First answer\nMore about the first answer");
    await faq.getByRole("textbox",{name:"Question",exact:true}).last().fill("Second question");
    const second=faq.getByRole("textbox",{name:"Content",exact:true}).last();
    await second.fill("Second answer");
    await second.focus();
    await chooseComponent(page,"Callouts and helpers","Hint");
    await faq.locator('[data-editor-block="Aviso"]').getByRole("textbox",{name:"Content",exact:true}).fill("Extra answer detail");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("textbox",{name:"Title *",exact:true}).click();
    await expect(faq).toHaveCount(1);
    await page.getByRole("button",{name:"Publish",exact:true}).click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Publish",exact:true}).click();
    await expect(page.getByText("Changes saved",{exact:true})).toBeVisible();
    await page.goto(server.origin+"/");
    const article=page.getByRole("article");
    await article.getByText("First question",{exact:true}).click();
    await expect.poll(()=>article.locator("details[open]").filter({hasText:"First question"}).innerText()).toContain("First answer\nMore about the first answer");
    await article.getByText("Second question",{exact:true}).click();
    await expect(article.locator("details[open]").filter({hasText:"Second question"})).toContainText("Second answer");
    await expect(article.getByText("Extra answer detail",{exact:true})).toHaveCount(1);
    await expect(article.getByText("Extra answer detail",{exact:true})).toBeVisible();
  }finally{await server.close();}
});

test("Enter keeps separate lines inside tabs, columns, and files", async ({page})=>{
  test.setTimeout(55_000);
  const server=await startWikiEditorServer({persist:true});
  try {
    await page.addInitScript(()=>{localStorage.setItem("txwiki.admin.lang","en");localStorage.setItem("txwiki.lang","en");});
    await page.goto(server.origin+"/admin/pages/edit/1?space=main");
    await waitForClassicEditor(page);
    await chooseComponent(page,"Text and structure","Tabs");
    const tabs=editablePage(page).locator('[data-editor-block="Tabs"]');
    await page.getByRole("textbox",{name:"Title *",exact:true}).click();
    const bodies=tabs.getByRole("textbox",{name:"Content",exact:true});
    await bodies.first().click();
    await page.keyboard.type("Install using npm");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Then start the server");
    await expect.poll(()=>bodies.first().innerText()).toBe("Install using npm\nThen start the server");
    await bodies.nth(1).click();
    await page.keyboard.type("Install using bun");
    await expect(bodies).toHaveText(["Install using npm Then start the server","Install using bun",""], {useInnerText:true});
    await editablePage(page).locator(":scope > p").last().click();
    await chooseComponent(page,"Text and structure","Columns");
    const columns=editablePage(page).locator('[data-editor-block="Columnas"]').getByRole("textbox",{name:"Content",exact:true});
    await columns.first().click();
    await page.keyboard.type("First column");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Second line");
    await columns.nth(1).click();
    await page.keyboard.type("Second column");
    await editablePage(page).locator(":scope > p").last().click();
    await chooseComponent(page,"Code and data","File set");
    const files=editablePage(page).locator('[data-editor-block="Conjunto de archivos"]');
    const alternate=files.locator('[data-editor-field="Contenido alternativo"]');
    await alternate.click();
    await page.keyboard.type("first_command");
    await page.keyboard.press("Enter");
    await page.keyboard.type("second_command");
    await page.getByRole("button",{name:"Publish",exact:true}).click();
    await page.getByRole("alertdialog").getByRole("button",{name:"Publish",exact:true}).click();
    await expect(page.getByText("Changes saved",{exact:true})).toBeVisible();
    await page.goto(server.origin+"/");
    const article=page.getByRole("article");
    await expect.poll(()=>article.getByRole("tabpanel").innerText()).toContain("Install using npm\nThen start the server");
    await article.getByRole("tab",{name:"bun",exact:true}).click();
    await expect(article.getByText("Install using bun",{exact:true})).toBeVisible();
    await expect.poll(()=>article.getByText("First column Second line",{exact:true}).innerText()).toBe("First column\nSecond line");
    await expect(article.getByText("Second column",{exact:true})).toBeVisible();
    await page.goto(server.origin+"/admin/pages/edit/1?space=main");
    await expect.poll(()=>alternate.innerText()).toBe("first_command\nsecond_command");
  }finally{await server.close();}
});

test("classic toolbar stays inside the panel in both themes", async ({ page }, info) => {
  const server = await startWikiEditorServer();
  try {
    await page.addInitScript(() => localStorage.setItem("txwiki.admin.lang", "en"));
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(server.origin + "/admin/pages/edit/1?space=main");
      const toolbar = page.locator(".admin-classic-toolbar");
      await expect(toolbar.getByRole("menubar")).toBeVisible();
      await expect(toolbar.getByRole("menuitem", {name:"File",exact:true})).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
      const background = await toolbar.evaluate(element => getComputedStyle(element).backgroundColor);
      await expect(toolbar.locator(".tox-editor-header")).toHaveCSS("background-color", background);
      for (const width of [320,390,768,1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => toolbar.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      }
      await toolbar.screenshot({ path: info.outputPath("toolbar-" + theme + ".png"), animations: "disabled" });
    }
  } finally {
    await server.close();
  }
});


test("six-dot handle reorders components and preserves editing and undo", async ({ page }) => {
  const server = await startWikiEditorServer({ persist: true });
  try {
    await page.addInitScript(() => localStorage.setItem("txwiki.admin.lang", "en"));
    const hint = (title: string) => '<div data-tx-block="' +
      JSON.stringify(["Aviso", { "Título": title, Contenido: "Example content" }]).replaceAll('"', "&quot;") + '"></div>';
    const content = hint("First note") + "<p>Middle paragraph</p>" + hint("Second note");
    const pageRoute = /\/api\/admin\/pages\/home(?:\?|$)/;
    const loadFixture = (route: import("@playwright/test").Route) => route.request().method() === "GET"
      ? route.fulfill({ json: { page: { ...fixturePage, content: { en: content } } } }) : route.continue();
    await page.route(pageRoute, loadFixture);
    await page.goto(server.origin + "/admin/pages/edit/1?space=main");
    const editor = await waitForClassicEditor(page);
    const notes = editor.locator(':scope > [data-editor-block="Aviso"]:not(.mce-offscreen-selection *)');
    const second = notes.filter({ hasText: "Second note" });
    const handle = second.getByRole("button", { name: "Edit component: Hint" });
    const middle = editor.getByText("Middle paragraph");
    await handle.scrollIntoViewIfNeeded();
    const start = (await handle.boundingBox())!;
    const destination = (await middle.boundingBox())!;
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(destination.x + 20, destination.y + 2, { steps: 8 });
    await expect(middle).toHaveAttribute("data-editor-drop", "before");
    await page.mouse.up();
    const order = editor.locator(':scope > [data-editor-block="Aviso"], :scope > p').filter({ hasText: /note|Middle paragraph/ });
    await expect(order).toHaveText([/First note/, /Second note/, /Middle paragraph/]);
    await expect(editor.locator("[data-editor-drop], [data-editor-dragging]")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(order).toHaveText([/First note/, /Middle paragraph/, /Second note/]);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(order).toHaveText([/First note/, /Second note/, /Middle paragraph/]);

    await handle.press("Alt+ArrowDown");
    await expect(order).toHaveText([/First note/, /Middle paragraph/, /Second note/]);
    await handle.press("Alt+ArrowUp");
    await expect(order).toHaveText([/First note/, /Second note/, /Middle paragraph/]);

    await handle.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
    await page.unroute(pageRoute, loadFixture);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
    await page.goto(server.origin + "/");
    const article = page.getByRole("article");
    await expect(article.getByText("Middle paragraph", { exact: true })).toBeVisible();
    const positions = await article.evaluate(node => {
      const content = node.textContent ?? "";
      return ["First note", "Second note", "Middle paragraph"].map(text => content.indexOf(text));
    });
    expect(positions[0]).toBeGreaterThanOrEqual(0);
    expect(positions[1]).toBeGreaterThan(positions[0]);
    expect(positions[2]).toBeGreaterThan(positions[1]);
  } finally {
    await server.close();
  }
});
