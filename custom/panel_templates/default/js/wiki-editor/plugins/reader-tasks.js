(() => {
  window.TxWikiEditorPlugins['reader-tasks'] = (editor, c) =>
    c.add('wikireadertasks', c.t('Tareas del lector', 'Reader task list'), 'checklist', () =>
      c.replace(
        null,
        '<ul data-reader-tasks="true"><li><input type="checkbox" disabled> ' +
          c.esc(c.t('Tarea', 'Task')) +
          '</li></ul>',
      ),
    );
})();
