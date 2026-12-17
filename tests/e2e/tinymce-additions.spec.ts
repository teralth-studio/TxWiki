import { clickEditorTool, openPagePreview, setEditorSource } from '../helpers/editor-tools';
import { editablePage, waitForClassicEditor } from '../helpers/classic-editor';
import { test, expect } from '@playwright/test';
import { startWikiEditorServer } from '../helpers/wiki-editor-server';
let server: any;
test.beforeAll(async () => {
  server = await startWikiEditorServer();
});
test.afterAll(async () => server.close());
async function edit(page: any, theme = 'dark', width = 1440) {
  const errors: string[] = [];
  page.on('request', (req: any) => {
    if (req.url().includes('/api/client-log')) errors.push(req.postData() || '');
  });
  page.on('pageerror', (error: Error) => errors.push(error.message));
  page.on('console', (message: any) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript((theme: string) => {
    localStorage.setItem('txwiki.theme', theme);
    localStorage.setItem('txwiki.admin.lang', 'en');
    document.cookie = 'teralth_cookie_consent=accepted; path=/';
  }, theme);
  await page.goto(server.origin + '/admin/pages/edit/1?space=main');
  try {
    await waitForClassicEditor(page);
  } catch (error) {
    throw Error(errors.join('\n') + '\n' + (await page.locator('html > body').innerText()) + '\n' + error);
  }
}
async function set(page: any, html: string) {
  await setEditorSource(page, html);
}
async function preview(page: any) {

  return openPagePreview(page);
}
for (const theme of ['light', 'dark'])
  test(
    'additional public blocks follow ' + theme + ' theme, retain nesting and work on mobile',
    async ({ page }) => {
      await edit(page, theme, 390);
      await setEditorSource(
        page,
        '<h1>Guide</h1><section class="wiki-steps"><section class="wiki-step"><h3>Install</h3><div class="wiki-item-body"><details><summary>Nested</summary><p>Body</p></details></div></section></section><section class="wiki-tabs" data-sync="os"><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body">Win</div></section><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body">Linux content</div></section></section><section class="wiki-tabs" data-sync="os"><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body">Other Linux</div></section><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body">Other Win</div></section></section><span data-glossary="Definition">Term</span><time datetime="2000-01-01T00:00:00Z" data-countdown="true" data-zero="Finished">Date</time>',
      );
      const frame = await preview(page);
      await frame.getByRole('tab', { name: 'Linux', exact: true }).first().click();
      await expect(frame.getByText('Other Linux', { exact: true })).toBeVisible();
      await expect(frame.getByText('Other Win', { exact: true })).toBeHidden();
      await expect(frame.locator('[data-countdown]')).toContainText('Finished');
      await frame.getByText('Nested', { exact: true }).click();
      await expect(frame.getByText('Body', { exact: true })).toBeVisible();
      await frame.getByRole('button', { name: 'Term', exact: true }).click();
      await expect(page.getByText('Definition', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      expect(await frame.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await frame.screenshot({ path: test.info().outputPath(theme + '-mobile-blocks.png') });
    },
  );
test('source code sanitises on the server, supports undo, and discards unapplied changes', async ({
  page,
}) => {
  await edit(page);
  await clickEditorTool(page, 'Source code');
  const dialog = page.getByRole('dialog', { name: 'Source code' });
  const code = dialog.getByRole('textbox', { name: 'Source code' });
  const editor = editablePage(page);
  await code.fill('<h2>Changed</h2><script>alert(1)</script>');
  const sanitized = page.waitForResponse(response => response.url().endsWith('/api/admin/editor/source'));
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
  expect(await (await sanitized).json()).toMatchObject({ html: '<h2>Changed</h2>', changed: true });
  await expect(dialog).toHaveCount(0);
  await expect(editor.getByRole('heading',{name:'Changed'})).toBeVisible();
  await page.getByRole('menubar').getByRole('menuitem', { name:'Edit',exact:true }).click();
  await page.getByRole('menuitem',{name:'Undo',exact:true}).click();
  await expect(editor).toContainText('Documentation');
  await clickEditorTool(page, 'Source code');
  await code.fill('<p>Unapplied edit</p>');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor).toContainText('Documentation');
  await expect(editor).not.toContainText('Unapplied edit');
});
test('math and diagrams load locally only when required and reject executable directives', async ({
  page,
}) => {
  await edit(page);
  expect(await page.locator('script[src*="/vendor/wiki/math"]').count()).toBe(0);
  await set(
    page,
    '<div data-math="block">x^2 + y^2</div><pre data-diagram="mermaid" data-title="Flow" data-description="Start to finish">flowchart TD\n A[Start] --> B[Finish]</pre>',
  );
  const frame = await preview(page);
  await expect(frame.locator('.katex')).toBeVisible({ timeout: 15000 });
  const diagram = frame.getByRole('img',{name:'Mermaid',exact:true});
  await expect(diagram.locator('svg')).toBeVisible({ timeout: 15000 });
  await expect(diagram).toContainText('Start');
  await expect(diagram).toContainText('Finish');
  await page.getByRole('dialog',{name:'Preview'}).getByRole('button',{name:'Close'}).click();
  await set(page, '<pre data-diagram="mermaid">flowchart TD\n click A "https://evil.test"</pre>');
  await expect((await preview(page)).getByRole('alert')).toBeVisible();
});
test('KaTeX formula insertion is available in the rich text toolbar', async ({ page }) => {
  await edit(page);
  await setEditorSource(page, '<p>Equation:</p>');
  await editablePage(page).getByText('Equation:', { exact: true }).click();
  await clickEditorTool(page, 'TeX formula');
  const formula = editablePage(page).locator('[data-editor-block="Fórmula TeX"] [data-editor-field="Expresión TeX"]');
  await formula.fill('\\frac{a}{b}');
  await expect(formula).toHaveText('\\frac{a}{b}');
  const frame = await preview(page);
  await expect(frame.locator('.katex')).toBeVisible({ timeout: 15000 });
  await expect(frame.locator('.katex annotation')).toHaveText('\\frac{a}{b}');
});
test('variables are text-only and copied commands use the current value', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__copies = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => (window as any).__copies.push(value) },
    });
  });
  await edit(page);
  await setEditorSource(
    page,
    '<section class="wiki-variables"><h3>Variables</h3><p data-variable="host" data-default="localhost">Server</p></section><code class="cmd">connect {host}</code>',
  );
  const frame = await preview(page);
  await frame.getByRole('textbox', { name: 'Server', exact: true }).fill('<sample>');
  await frame.locator('.cmd').getByRole('button', { name: 'Copy', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__copies.at(-1)))
    .toBe('connect <sample>');
  await expect(frame.locator('.cmd sample')).toHaveCount(0);
});
test('steps can be added and reordered inline without losing nested bodies', async ({ page }) => {
  await edit(page);
  await clickEditorTool(page, 'Steps');
  const steps = editablePage(page).locator(':scope > [data-editor-block="Pasos"]');
  const titles = steps.locator('[data-editor-field="Elementos"]');
  await titles.first().fill('First');
  await steps.locator('[data-editor-field="Textos"]').first().fill('Keep first body');
  await steps.locator('[data-editor-field="Textos"]').first().click();
  await clickEditorTool(page, 'Hint');
  const hint = steps.locator('[data-editor-block="Aviso"]');
  await hint.getByRole('textbox', { name: 'Title', exact: true }).fill('Keep nested hint');
  await steps.getByRole('button', { name: '+ Add step', exact: true }).click();
  await titles.last().fill('Second');
  await steps.getByRole('button', { name: 'Move step up', exact: true }).click();
  await expect(titles).toHaveText(['Second', 'First']);
  await expect(steps.locator('li').nth(1)).toContainText('Keep first body');
  await expect(steps.locator('li').nth(1)).toContainText('Keep nested hint');
  const preview = await openPagePreview(page);
  await expect(preview.getByRole('listitem').nth(1)).toContainText('Keep nested hint');
});
test('every supported Mermaid template renders locally without optional ELK code', async ({ page }) => {
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname));
  await edit(page);
  const diagrams: [string, string][] = [
    ['mindmap\n root((Project))\n  Docs\n  Code', 'Project'],
    ['classDiagram\n class Page {\n  +title\n }', 'Page'],
    ['sequenceDiagram\n Reader->>Wiki: Open\n Wiki-->>Reader: Page', 'Reader'],
    ['stateDiagram-v2\n [*] --> Draft\n Draft --> Published', 'Draft'],
    ['flowchart TD\n Start --> Write\n Write --> Review', 'Start'],
  ];
  const html = diagrams.map(([diagram]) =>
    '<pre data-diagram="mermaid">' + diagram.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</pre>',
  ).join('');
  await setEditorSource(page, html);
  const frame = await preview(page);
  const rendered = frame.getByRole('img', { name: 'Mermaid', exact: true });
  await expect(rendered).toHaveCount(diagrams.length, { timeout: 15000 });
  for (const [index, [, label]] of diagrams.entries()) {
    await expect(rendered.nth(index).locator('svg')).toContainText(label);
  }
  expect(requested.some(resource => /\/wiki-assets\/elk-/.test(resource))).toBe(false);
});
