(() => {
  window.TxWikiEditorPlugins['zen-mode'] = (editor, c) => {
    const toggle = () => document.body.classList.toggle('wiki-zen');
    const leave = (event) => {
      if (event.key === 'Escape') document.body.classList.remove('wiki-zen');
    };
    c.add('wikizen', c.t('Modo concentración', 'Zen mode'), 'fullscreen', toggle);
    editor.addShortcut('meta+shift+f', c.t('Modo concentración', 'Zen mode'), toggle);
    document.addEventListener('keydown', leave);
    editor.on('remove', () => {
      document.removeEventListener('keydown', leave);
      document.body.classList.remove('wiki-zen');
    });
  };
})();
