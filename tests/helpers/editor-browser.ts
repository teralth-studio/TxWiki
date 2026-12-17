import { test as base, expect } from '@playwright/test';
import { waitForClassicEditor } from './classic-editor';
import { openPagePreview, setEditorSource } from './editor-tools';
import { startWikiEditorServer } from './wiki-editor-server';

type EditorFixture = Awaited<ReturnType<typeof startWikiEditorServer>> & {
  edit(): Promise<void>;
  set(html: string): Promise<void>;
  preview(): ReturnType<typeof openPagePreview>;
};

export const test = base.extend<{ wiki: EditorFixture }>({
  wiki: async ({ page }, use) => {
    const server = await startWikiEditorServer({ persist: true });
    try {
      await page.addInitScript(() => {
        document.cookie = 'teralth_cookie_consent=accepted; path=/';
        localStorage.setItem('txwiki.lang', 'en');
        localStorage.setItem('txwiki.admin.lang', 'en');
      });
      const edit = async () => {
        await page.goto(server.origin + '/admin/pages/edit/1?space=main');
        await waitForClassicEditor(page);
      };
      await use({ ...server, edit, set: html => setEditorSource(page, html), preview: () => openPagePreview(page) });
    } finally {
      await server.close();
    }
  },
});

export { expect };
