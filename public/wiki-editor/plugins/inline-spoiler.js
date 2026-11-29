(() => {
  window.TxWikiEditorPlugins['inline-spoiler'] = (editor, c) =>
    c.add('wikiinlinespoiler', c.t('Spoiler en línea', 'Inline spoiler'), 'collapse', () =>
      editor.insertContent(
        '<span class="spoiler-inline" data-spoiler="true">' +
          (editor.selection.getContent() || c.esc(c.t('Spoiler', 'Spoiler'))) +
          '</span>',
      ),
    );
})();
