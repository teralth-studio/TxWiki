(() => {
  window.TxWikiEditorPlugins['internal-notes'] = (editor, c) => {
    if (!c.capabilities?.internalNotes) return;
    c.add('wikiinternal', c.t('Nota interna', 'Internal note'), 'lock', () => {
      const html = editor.selection.getContent() || '<p></p>';
      c.replace(null, '<aside data-internal="true">' + html + '</aside>');
    });
    c.add('wikiinternalinline', c.t('Nota interna en línea', 'Inline internal note'), 'lock', () =>
      editor.insertContent(
        '<span data-internal="true">' +
          (editor.selection.getContent() || c.esc(c.t('Nota interna', 'Internal note'))) +
          '</span>',
      ),
    );
  };
})();
