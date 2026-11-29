(() => {
  window.TxWikiEditorPlugins.autosave = (editor, c) => {
    const key = () =>
      'txwiki:draft:' +
      c.storageKey +
      ':' +
      location.pathname +
      ':' +
      (document.querySelector('#editLanguage,#wipLanguage')?.value || 'en');
    let timer,
      disposed = false,
      lastKey = '';
    const sessionDrafts = new Set();
    const read = () => c.getHtml?.() || editor.getContent();
    const save = () => {
      clearTimeout(timer);
      const target = key(),
        html = read();
      sessionDrafts.add(target);
      timer = setTimeout(() => {
        if (disposed) return;
        try {
          if (html.length <= 2 * 1024 * 1024)
            localStorage.setItem(target, JSON.stringify({ html, at: Date.now() }));
        } catch {}
      }, 1500);
    };
    const restore = () => {
      const target = key();
      if (lastKey === target || sessionDrafts.has(target) || disposed || !editor.initialized) return;
      lastKey = target;
      try {
        const draft = JSON.parse(localStorage.getItem(target));
        if (
          typeof draft?.html === 'string' &&
          draft.html.length <= 2 * 1024 * 1024 &&
          Number.isFinite(draft.at) &&
          Date.now() - draft.at < 30 * 86400000 &&
          draft.html !== read()
        )
          editor.windowManager.confirm(
            c.t(
              '¿Restaurar el borrador guardado en este dispositivo?',
              'Restore the draft saved on this device?',
            ),
            (yes) => {
              if (disposed || key() !== target || !editor.getBody()?.isConnected) return;
              if (yes) editor.undoManager.transact(() => editor.setContent(draft.html));
              else localStorage.removeItem(target);
            },
          );
      } catch {}
    };
    editor.on('init', () => queueMicrotask(restore));
    editor.on('SetContent', () => queueMicrotask(restore));
    editor.on('input change undo redo', save);
    const saved = () => {
      clearTimeout(timer);
      try {
        localStorage.removeItem(key());
      } catch {}
    };
    const loggedOut = () => {
      clearTimeout(timer);
      disposed = true;
    };
    document.addEventListener('wiki:page-saved', saved);
    document.addEventListener('wiki:logout', loggedOut);
    editor.on('remove', () => {
      clearTimeout(timer);
      disposed = true;
      document.removeEventListener('wiki:page-saved', saved);
      document.removeEventListener('wiki:logout', loggedOut);
    });
  };
})();
