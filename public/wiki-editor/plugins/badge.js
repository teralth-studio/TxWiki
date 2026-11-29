(() => {
  window.TxWikiEditorPlugins.badge = (editor, c) => {
    c.add('wikibadge', c.t('Etiqueta', 'Badge'), 'addtag', () => {
      const node = c.selected('[data-badge]');
      c.dialog(
        c.t('Etiqueta', 'Badge'),
        [
          c.input('text', c.t('Texto', 'Text')),
          c.select('color', c.t('Color', 'Color'), ['neutral', 'success', 'info', 'warning', 'error']),
        ],
        {
          text: node?.textContent || editor.selection.getContent({ format: 'text' }),
          color: node?.dataset.badge || 'neutral',
        },
        (data) => {
          if (!TxWikiBlockSchema.valid('data-badge', data.color)) return false;
          c.replace(
            node,
            '<span data-badge="' + data.color + '">' + c.esc(data.text.slice(0, 120)) + '</span>',
          );
        },
      );
    });
  };
})();
