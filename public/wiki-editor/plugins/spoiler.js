(() => {
  window.TxWikiEditorPlugins.spoiler = (editor, c) => {
    const { t, esc, add, selected, replace, dialog, input, check, preserved } = c;
    const open = (editing = false) => {
      const node = editing ? selected('details.wiki-spoiler') : null;
      dialog(
        t('Spoiler', 'Spoiler'),
        [
          input('title', t('Título', 'Title')),
          check('expanded', t('Abierto por defecto', 'Open by default')),
        ],
        {
          title: node?.querySelector(':scope > summary')?.textContent || '',
          expanded: node?.dataset.open === 'true',
        },
        (data) => {
          replace(
            node,
            '<details class="wiki-spoiler" data-open="' +
              data.expanded +
              '"' +
              (data.expanded ? ' open' : '') +
              '><summary>' +
              esc(data.title.slice(0, 150) || t('Detalles', 'Details')) +
              '</summary><div class="spoiler-body">' +
              preserved(node, ':scope > .spoiler-body') +
              '</div></details>',
          );
        },
      );
    };
    add('wikispoiler', t('Spoiler', 'Spoiler'), 'collapse', () => open());
    add('wikieditspoiler', t('Editar spoiler', 'Edit spoiler'), 'edit-block', () => open(true));
    editor.ui.registry.addContextToolbar('wikiSpoiler', {
      predicate: (node) => node.matches('details.wiki-spoiler'),
      items: 'wikieditspoiler',
      position: 'node',
      scope: 'node',
    });
    editor.on('NodeChange', () =>
      editor
        .getBody()
        .querySelectorAll('details.wiki-spoiler,details.wiki-callout,details.wiki-api')
        .forEach((node) => {
          node.open = true;
        }),
    );
  };
})();
