(() => {
  window.TxWikiEditorPlugins.anchors = (editor, c) => {
    const assign = () => {
      TxWikiBlockSchema.assignBlockIds(editor.getBody());
    };
    editor.on('init SetContent change', assign);
  };
})();
