(() => {
  window.TxWikiEditorPlugins.mentions = (editor, c) => {
    const pages = async (pattern) => {
      const result = await c.api('/api/admin/pages');
      return (result.pages || [])
        .map((page) => ({
          title: Object.values(page.titles || {})[0] || page.slug,
          id: page.id,
          slug: page.slug,
        }))
        .filter((page) => page.title.toLowerCase().includes(pattern.toLowerCase()))
        .slice(0, 20);
    };
    editor.ui.registry.addAutocompleter('wikiLinks', {
      trigger: '[[',
      minChars: 0,
      fetch: async (pattern) =>
        (await pages(pattern)).map((page) => ({ text: page.title, value: String(page.id) })),
      onAction: async (api, range, value) => {
        editor.selection.setRng(range);
        editor.insertContent(
          '<aside class="wiki-page-embed" data-page-id="' +
            c.esc(value) +
            '">' +
            c.esc(c.t('Página enlazada', 'Linked page')) +
            '</aside>',
        );
        api.hide();
      },
    });
    editor.ui.registry.addAutocompleter('wikiMentions', {
      trigger: '@',
      minChars: 1,
      fetch: async (pattern) => {
        const result = await c.api(
          (c.endpoints?.mentions || '/api/admin/editor/mentions') + '?q=' + encodeURIComponent(pattern),
        );
        return (result.users || [])
          .slice(0, 20)
          .map((user) => ({ text: user.username, value: user.username }));
      },
      onAction: (api, range, value) => {
        editor.selection.setRng(range);
        editor.insertContent('<span class="wiki-mention">@' + c.esc(value) + '</span> ');
        api.hide();
      },
    });
  };
})();
