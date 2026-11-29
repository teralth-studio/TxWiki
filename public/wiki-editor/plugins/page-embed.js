(() => {
  window.TxWikiEditorPlugins['page-embed'] = (editor, c) =>
    c.add('wikipageembed', c.t('Insertar página', 'Page embed'), 'embed-page', async () => {
      try {
        const result = await c.api('/api/admin/pages');
        if (!editor.getBody()?.isConnected) return;
        const pages = result.pages || [];
        c.dialog(
          c.t('Insertar página', 'Page embed'),
          [
            c.select(
              'page',
              c.t('Página', 'Page'),
              pages.map((page) => ({
                text: Object.values(page.titles || {})[0] || page.slug,
                value: String(page.id),
              })),
            ),
          ],
          { page: String(pages[0]?.id || '') },
          (data) => {
            if (!TxWikiBlockSchema.valid('data-page-id', data.page)) return false;
            c.replace(
              c.selected('[data-page-id]'),
              '<aside class="wiki-page-embed" data-page-id="' +
                data.page +
                '">' +
                c.esc(c.t('Página enlazada', 'Linked page')) +
                '</aside>',
            );
          },
        );
      } catch (error) {
        editor.windowManager.alert(error.message);
      }
    });
})();
