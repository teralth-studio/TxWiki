import { test, expect } from '../helpers/editor-browser';
import AxeBuilder from '@axe-core/playwright';

for (const theme of ['light', 'dark']) {
  test(`documentation preview passes focused accessibility checks in ${theme}`, async ({ page, wiki }) => {
    await page.emulateMedia({ colorScheme: theme as 'light' | 'dark', reducedMotion: 'reduce' });
    await wiki.edit();
    await wiki.set(
      '<h1>Guide</h1><p>Readable content.</p><section class="wiki-tabs"><section class="wiki-tab"><h3>Windows</h3><div class="wiki-item-body"><p>Install.</p></div></section><section class="wiki-tab"><h3>Linux</h3><div class="wiki-item-body"><p>Run.</p></div></section></section><figure class="wiki-before-after"><img src="/test-image.svg" alt="Before"><img src="/test-image.svg" alt="After"></figure>',
    );

    const frame = await wiki.preview();
    await frame.locator('img').first().evaluate((image: HTMLImageElement) => image.decode());
    await expect(page.getByRole('dialog', { name: 'Preview', exact: true })).toHaveCSS('opacity', '1');

    const preview = await new AxeBuilder({ page })
      .include('.wiki-editor-preview')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .setLegacyMode()
      .analyze();
    expect(preview.violations).toEqual([]);
  });

  test(`page editor passes focused accessibility checks in ${theme}`, async ({ page, wiki }) => {
    await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
    await wiki.edit();
    const editor = await new AxeBuilder({ page })
      .include('[data-tinymce-mount]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .setLegacyMode()
      .analyze();
    expect(editor.violations).toEqual([]);
  });
}
