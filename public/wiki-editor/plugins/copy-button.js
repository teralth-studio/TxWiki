(() => {
  window.TxWikiEditorPlugins['copy-button'] = (editor, c) =>
    c.add('wikicopysettings', c.t('Botón de copiar', 'Copy button'), 'copy', () => {
      const node = c.selected(
        'details.wiki-spoiler,blockquote,.wiki-steps,.wiki-faq,.wiki-tabs,.wiki-columns,.wiki-changelog,.wiki-file-tree,.wiki-api,.wiki-copyable,code.cmd',
      );
      if (!node) return;
      c.dialog(
        c.t('Botón de copiar', 'Copy button'),
        [c.select('mode', c.t('Mostrar botón de copiar', 'Show copy button'), ['auto', 'yes', 'no'])],
        { mode: node.dataset.copy || 'auto' },
        (data) => {
          if (!TxWikiBlockSchema.valid('data-copy', data.mode)) return false;
          editor.undoManager.transact(() => editor.dom.setAttrib(node, 'data-copy', data.mode));
          editor.dispatch('change');
        },
      );
    });
})();
