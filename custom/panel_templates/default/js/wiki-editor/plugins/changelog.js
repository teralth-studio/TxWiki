(() => {
  window.TxWikiEditorPlugins.changelog = (editor, c) =>
    c.collection(
      'changelog',
      c.t('Historial de cambios', 'Changelog'),
      '.wiki-changelog',
      'wiki-changelog-entry',
    );
})();
