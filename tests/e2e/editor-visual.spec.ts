import { test, expect } from '../helpers/editor-browser';

for (const theme of ['light', 'dark']) {
  for (const width of [390, 1440]) {
    test(`block gallery visual ${theme} ${width}`, async ({ page, wiki }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(value => localStorage.setItem('txwiki.theme', value), theme);
      await wiki.edit();

      await wiki.set(
        '<h1>Documentation blocks</h1><p>Text and <span data-badge="success">New</span></p><section class="wiki-steps"><section class="wiki-step"><h3>Install</h3><div class="wiki-item-body"><p>Nested content.</p></div></section><section class="wiki-step"><h3>Configure</h3><div class="wiki-item-body"><blockquote>Keep it clear.</blockquote></div></section></section><section class="wiki-faq"><details><summary>Question</summary><div class="wiki-item-body"><p>Answer</p></div></details></section><section class="wiki-columns"><section class="wiki-column"><h3>First</h3><div class="wiki-item-body"><p>Column content.</p></div></section><section class="wiki-column"><h3>Second</h3><div class="wiki-item-body"><p>More content.</p></div></section></section><time datetime="2000-01-01T00:00:00Z" data-countdown="true" data-zero="Finished">Date</time><div data-math="block">x^2 + y^2</div>',
      );

      const frame = await wiki.preview();
      const root = page.locator('html');
      if (theme === 'dark') await expect(root).toHaveClass(/\bdark\b/);
      else await expect(root).not.toHaveClass(/\bdark\b/);
      await expect(frame.locator('.katex')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (width === 390) {
        await frame.evaluate((element: HTMLElement) =>
          element.style.setProperty('height', '720px', 'important'),
        );
      }

      const snapshot = `blocks-${theme}-${width}.png`;
      if (width === 390) {
        await frame.scrollIntoViewIfNeeded();
        const bounds = await frame.boundingBox();
        if (!bounds) throw new Error('The preview frame is not visible.');

        const image = await page.screenshot({
          animations: 'disabled',
          scale: 'css',
          clip: {
            x: Math.round(bounds.x),
            y: Math.round(bounds.y),
            width: Math.round(bounds.width),
            height: 720,
          },
        });
        expect(image).toMatchSnapshot(snapshot, { maxDiffPixelRatio: 0.01 });
      } else {
        await expect(frame).toHaveScreenshot(snapshot, {
          animations: 'disabled',
          maxDiffPixelRatio: 0.01,
        });
      }
    });
  }
}
