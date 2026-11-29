(() => {
  window.TxWikiEditorPlugins.kbd = (editor, c) =>
    c.add('wikikbd', c.t('Tecla', 'Keyboard key'), 'wiki-keyboard', () => {
      editor.formatter.register('wikikbd', { inline: 'kbd' });
      editor.formatter.toggle('wikikbd');
    });
})();
