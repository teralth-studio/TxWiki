import { test, expect } from '../helpers/editor-browser';
import AxeBuilder from '@axe-core/playwright';

for (const theme of ['light', 'dark']) {
  test(`documentation preview passes focused accessibility checks in ${theme}`, async ({ page, wiki }) => {
    await wiki.edit();
    if (theme === 'light') await page.locator('#themeToggle').click();
    await wiki.set(
      '<h1>Guide</h1><p>Readable content.</p><section class="wiki-tabs"><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body"><p>Install.</p></div></section><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body"><p>Run.</p></div></section></section><figure class="wiki-before-after"><img src="/test-image.svg" alt="Before"><img src="/test-image.svg" alt="After"></figure>',
    );

    const frame = await wiki.preview();
    await frame.locator('img').first().evaluate((image: HTMLImageElement) => image.decode());

    const preview = await new AxeBuilder({ page })
      .include('.wiki-editor-preview')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .setLegacyMode()
      .analyze();
    expect(preview.violations).toEqual([]);
  });

  test(`page editor passes focused accessibility checks in ${theme}`, async ({ page, wiki }) => {
    await wiki.edit();
    if (theme === 'light') await page.locator('#themeToggle').click();
    const snapshot = await page.evaluate(() => {
      const documentCopy = document.documentElement.cloneNode(true) as HTMLElement;
      const editorCopy = document.querySelector('#pageEditor')!.cloneNode(true);
      documentCopy.querySelectorAll('script').forEach((script) => script.remove());
      documentCopy.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((link) => {
        link.href = new URL(link.href, location.href).href;
      });
      documentCopy.querySelector('body')!.replaceChildren(editorCopy);
      return `<!doctype html>${documentCopy.outerHTML}`;
    });
    const auditPage = await page.context().newPage();
    await auditPage.setContent(snapshot);
    let editor;
    try {
      editor = await new AxeBuilder({ page: auditPage })
        .include('#editContent')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .setLegacyMode()
        .analyze();
    } finally {
      await auditPage.close();
    }
    expect(editor.violations).toEqual([]);
  });
}
