(() => {
  window.TxWikiEditorPlugins.steps = (editor, c) =>
    c.collection('steps', c.t('Pasos', 'Steps'), '.wiki-steps', 'wiki-step');
})();
