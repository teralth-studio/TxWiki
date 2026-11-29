(() => {
  window.TxWikiEditorPlugins.columns = (editor, c) =>
    c.collection('columns', c.t('Columnas', 'Columns'), '.wiki-columns', 'wiki-column');
})();
