import { clickEditorTool, openPagePreview } from '../helpers/editor-tools';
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
    localStorage.setItem('wiki-theme', theme);
    document.cookie = 'teralth_cookie_consent=accepted; path=/';
  }, theme);
  await page.goto(server.origin + '/admin/pages/edit/1?space=main');
  try {
    await expect(page.locator('#savePage')).toBeEnabled({ timeout: 15000 });
  } catch (error) {
    throw Error(errors.join('\n') + '\n' + (await page.locator('html > body').innerText()) + '\n' + error);
  }
}
async function set(page: any, html: string) {
  await page.evaluate((html) => {
    const editor = (window as any).tinymce.get('editContent');
    editor.setContent(html);
    editor.dispatch('change');
  }, html);
}
async function preview(page: any) {

  return openPagePreview(page);
}
for (const theme of ['light', 'dark'])
  test(
    'additional public blocks follow ' + theme + ' theme, retain nesting and work on mobile',
    async ({ page }) => {
      await edit(page, theme, 390);
      await set(
        page,
        '<h1>Guide</h1><section class="wiki-steps"><section class="wiki-step"><h3>Install</h3><div class="wiki-item-body"><details><summary>Nested</summary><p>Body</p></details></div></section></section><section class="wiki-tabs" data-sync="os"><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body">Win</div></section><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body">Linux content</div></section></section><section class="wiki-tabs" data-sync="os"><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body">Other Win</div></section><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body">Other Linux</div></section></section><span data-glossary="Definition">Term</span><time datetime="2000-01-01T00:00:00Z" data-countdown="true" data-zero="Finished">Date</time>',
      );
      const frame = await preview(page);
      await frame.getByRole('tab', { name: 'Linux', exact: true }).first().click();
      await expect(frame.locator('.wiki-tab').nth(3)).toBeVisible();
      await expect(frame.locator('.wiki-tab').nth(2)).toBeHidden();
      await expect(frame.locator('[data-countdown]')).toHaveText('Finished');
      await frame.locator('[data-glossary]').focus();
      await expect(frame.getByRole('tooltip')).toHaveText('Definition');
      expect(await frame.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await frame.screenshot({ path: test.info().outputPath(theme + '-mobile-blocks.png') });
    },
  );
test('source code sanitises on the server, supports undo, and confirms dirty cancellation', async ({
  page,
}) => {
  await edit(page);
  await clickEditorTool(page, 'Source code');
  const dialog = page.locator('dialog.tx-dialog');
  await expect(dialog.locator('.cm-editor')).toBeVisible();
  await dialog.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('<h2>Changed</h2><script>alert(1)</script>');
  await dialog.getByRole('button', { name: 'Save code', exact: true }).click();
  await expect(dialog.locator('.wiki-source-review')).toContainText('Unsupported content');
  await expect(page.locator('#editContent')).not.toContainText('Changed');
  await dialog.getByRole('button', { name: 'Save code', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#editContent h2')).toHaveText('Changed');
  await page.evaluate(() => (window as any).tinymce.get('editContent').undoManager.undo());
  await expect(page.locator('#editContent')).toContainText('Documentation');
  await clickEditorTool(page, 'Source code');
  await expect(dialog.locator('.cm-editor')).toBeVisible();
  await dialog.locator('.cm-content').click();
  await page.keyboard.type('dirty');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing', exact: true }).click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(dialog).toHaveCount(0);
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
  await expect(frame.locator('.wiki-diagram-surface svg')).toBeVisible({ timeout: 15000 });
  await expect(frame.locator('.wiki-diagram-surface svg')).toContainText('Start');
  await expect(frame.locator('.wiki-diagram-surface svg')).toContainText('Finish');
  const result = await page.evaluate(async () => {
    try {
      await (window as any).TxWikiDiagram.render('flowchart TD\n click A "https://evil.test"', { id: 'bad' });
      return false;
    } catch {
      return true;
    }
  });
  expect(result).toBe(true);
});
test('KaTeX formula insertion is available in the rich text toolbar', async ({ page }) => {
  await edit(page);
  await set(page, '<p>Equation:</p>');
  await page.evaluate(() => {
    const editor = (window as any).tinymce.get('editContent');
    editor.selection.select(editor.getBody().querySelector('p'));
    editor.selection.collapse(false);
  });
  await clickEditorTool(page, 'Math & TeX');
  const dialog = page.locator('.tox-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'LaTeX', exact: true }).fill('\\frac{a}{b}');
  await expect(dialog.locator('.wiki-math-preview .katex')).toBeVisible({ timeout: 15000 });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const formula = page.locator('#editContent [data-math="block"]');
  await expect(formula).toHaveText('\\frac{a}{b}');
  const frame = await preview(page);
  await expect(frame.locator('.katex')).toBeVisible({ timeout: 15000 });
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
  await set(
    page,
    '<section class="wiki-variables"><h3>Variables</h3><p data-variable="host" data-default="localhost">Server</p></section><code class="cmd">connect {host}</code>',
  );
  const frame = await preview(page);
  await frame.getByRole('textbox').fill('<img src=x onerror=alert(1)>');
  await frame.locator('code.cmd').getByRole('button', { name: 'Copy', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__copies.at(-1)))
    .toBe('connect <img src=x onerror=alert(1)>');
  await expect(frame.locator('code.cmd img')).toHaveCount(0);
});
test('collection dialogs add and reorder steps without losing nested bodies', async ({ page }) => {
  await edit(page);
  await set(
    page,
    '<section class="wiki-steps"><section class="wiki-step"><h3>First</h3><div class="wiki-item-body"><p><strong>Keep formatting</strong></p></div></section></section>',
  );
  await page.locator('#editContent .wiki-step h3').click();
  await page.locator('#editContent .wiki-steps').hover({ position: { x: 3, y: 12 } });
  await page.getByRole('button', { name: 'Move or edit block' }).click();
  await page.getByRole('dialog', { name: 'Edit block…' }).getByRole('button', { name: 'Edit steps', exact: true }).click();
  const dialog = page.locator('.tox-dialog');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Title', exact: true }).fill('Second');
  await dialog.getByRole('button', { name: '↑', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#editContent .wiki-step h3').first()).toHaveText('Second');
  await expect(page.locator('#editContent strong')).toHaveText('Keep formatting');
});
test('every supported Mermaid template renders locally without optional ELK code', async ({ page }) => {
  await edit(page);
  await set(
    page,
    '<pre data-diagram="mermaid" data-title="Flow" data-description="Start and finish">flowchart TD\n A --> B</pre>',
  );
  const frame = await preview(page);
  await expect(frame.locator('svg')).toBeVisible();
  const diagrams = [
    'mindmap\n root((Project))\n  Docs\n  Code',
    'classDiagram\n class Page {\n  +title\n }',
    'sequenceDiagram\n Reader->>Wiki: Open\n Wiki-->>Reader: Page',
    'stateDiagram-v2\n [*] --> Draft\n Draft --> Published',
    'flowchart TD\n Start --> Write\n Write --> Review',
  ];
  const labels = ['Project', 'Page', 'Reader', 'Draft', 'Start'];
  for (let index = 0; index < diagrams.length; index++) {
    const result = await page.evaluate(
      async ({ source, index, label }) => {
        try {
          const svg = await (window as any).TxWikiDiagram.render(source, {
            id: 'template' + index,
            title: 'Template',
            description: 'Accessible diagram',
          });
          const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
          return {
            ok: svg.includes('<svg') && Boolean(document.documentElement.textContent?.includes(label)),
          };
        } catch (error) {
          return { ok: false, error: String(error) };
        }
      },
      { source: diagrams[index], index, label: labels[index] },
    );
    expect(result).toEqual({ ok: true });
  }
});
