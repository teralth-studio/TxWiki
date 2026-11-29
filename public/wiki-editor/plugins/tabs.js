(() => {
  window.TxWikiEditorPlugins.tabs = (editor, c) =>
    c.collection('tabs', c.t('Pestañas', 'Tabs'), '.wiki-tabs', 'wiki-tab', 'h3', [
      c.input('sync', c.t('Clave de sincronización', 'Sync key')),
    ]);
})();
