(() => {
  window.TxWikiEditorPlugins['smart-typography'] = (editor, c) => {
    let enabled = window.TxWikiEditorSettings?.smartTypography.enabled !== false;
    try {
      const stored = localStorage.getItem(c.storageKey + ':typography');
      if (stored === 'true' || stored === 'false') enabled = stored === 'true';
    } catch {}
    const emojis = { smile: '😄', heart: '❤️', warning: '⚠️', check: '✅', rocket: '🚀', sparkles: '✨' };
    editor.ui.registry.addAutocompleter('wikiEmoji', {
      trigger: ':',
      minChars: 1,
      fetch: (pattern) =>
        Promise.resolve(
          (editor.selection.getNode().closest('pre,code,kbd,a,[data-math],[data-diagram],[data-internal]')
            ? []
            : Object.entries(emojis)
          )
            .filter(([key]) => key.includes(pattern.toLowerCase()))
            .map(([key, value]) => ({ text: key + ' ' + value, value })),
        ),
      onAction: (api, range, value) => {
        editor.selection.setRng(range);
        editor.insertContent(c.esc(value));
        api.hide();
      },
    });
    c.add('wikitypography', c.t('Tipografía inteligente', 'Smart typography'), 'change-case', () => {
      enabled = !enabled;
      try {
        localStorage.setItem(c.storageKey + ':typography', String(enabled));
      } catch {}
    });
    editor.on('input', () => {
      if (
        !enabled ||
        editor.selection.getNode().closest('pre,code,kbd,a,[data-math],[data-diagram],[data-internal]')
      )
        return;
      const range = editor.selection.getRng();
      if (!range.collapsed || range.startContainer.nodeType !== 3) return;
      const node = range.startContainer,
        offset = range.startOffset,
        prefix = node.textContent.slice(0, offset);
      if (/https?:\/\/\S*$/.test(prefix)) return;
      const language = (
          document.querySelector('#editLanguage')?.value ||
          document.documentElement.lang ||
          'en'
        ).split('-')[0],
        quotes = ['es', 'fr'].includes(language) ? ['«', '»'] : language === 'de' ? ['„', '“'] : ['“', '”'];
      const replaced = prefix
        .replace(/\.\.\.$/, '…')
        .replace(/--$/, '—')
        .replace(/\(c\)$/i, '©')
        .replace(/(^|\s)"([^"\n]+)"$/, (_match, before, text) => before + quotes[0] + text + quotes[1])
        .replace(/:([a-z]+):$/, (match, name) => emojis[name] || match)
        .replace(/(^|\s)'([^'\n]+)'$/, '$1‘$2’');
      if (prefix === replaced) return;
      editor.undoManager.transact(() => {
        node.textContent = replaced + node.textContent.slice(offset);
        editor.selection.setCursorLocation(node, replaced.length);
      });
    });
  };
})();
