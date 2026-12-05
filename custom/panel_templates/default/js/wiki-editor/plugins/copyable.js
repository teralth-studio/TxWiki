(() => {
  window.TxWikiEditorPlugins.copyable = (editor, c) =>
    c.add('wikicopyable', c.t('Texto copiable', 'Copyable text'), 'copy', () =>
      c.dialog(
        c.t('Texto copiable', 'Copyable text'),
        [c.input('text', c.t('Texto', 'Text'))],
        { text: editor.selection.getContent({ format: 'text' }) },
        (data) =>
          c.replace(
            c.selected('.wiki-copyable'),
            '<code class="wiki-copyable">' + c.esc(data.text.slice(0, 4000)) + '</code>',
          ),
      ),
    );
})();
