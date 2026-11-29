(() => {
  window.TxWikiEditorPlugins.faq = (editor, c) =>
    c.collection('faq', 'FAQ', '.wiki-faq', 'wiki-faq-item', 'summary', [
      c.check('onlyOne', c.t('Solo una respuesta abierta', 'Only one answer open')),
    ]);
})();
