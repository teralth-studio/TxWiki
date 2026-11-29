(() => {
  window.TxWikiEditorPlugins['inline-command'] = (editor, c) =>
    c.add('wikicommand', c.t('Comando en línea', 'Inline command'), 'sourcecode', () => {
      editor.formatter.register('wikicommand', { inline: 'code', classes: 'cmd' });
      editor.formatter.toggle('wikicommand');
    });
})();
