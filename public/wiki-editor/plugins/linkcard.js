(() => {
  window.TxWikiEditorPlugins.linkcard = (editor, c) => {
    const { t, esc, add, selected, replace, dialog, input, safeUrl } = c;
    const open = (node = null) => {
      dialog(
        t('Tarjeta de enlace', 'Link card'),
        [
          input('label', t('Título', 'Title')),
          input('description', t('Descripción', 'Description')),
          input('url', 'URL'),
        ],
        {
          label: node?.querySelector('strong')?.textContent || '',
          description: node?.querySelector('small')?.textContent || '',
          url: node?.getAttribute('href') || '',
        },
        (data) => {
          const url = safeUrl(data.url);
          if (!url) throw Error(t('URL no válida', 'Invalid URL'));
          const external = new URL(url, location.origin).origin !== location.origin;
          replace(
            node,
            '<a class="external-link-card wiki-linkcard" href="' +
              esc(url) +
              '"' +
              (external ? ' target="_blank" rel="noopener noreferrer"' : '') +
              '><i class="fa-solid ' +
              (external ? 'fa-arrow-up-right-from-square' : 'fa-file-lines') +
              '" aria-hidden="true"></i><span><strong>' +
              esc(data.label.slice(0, 150)) +
              '</strong><small>' +
              esc(data.description.slice(0, 500)) +
              '</small></span></a>',
          );
        },
      );
    };
    add('wikilinkcard', t('Tarjeta de enlace', 'Link card'), 'link', () => open());
    add('wikieditlinkcard', t('Editar enlace', 'Edit link card'), 'edit-block', () =>
      open(selected('a.external-link-card')),
    );
    editor.ui.registry.addContextToolbar('wikiLinkcard', {
      predicate: (node) => node.matches('a.external-link-card'),
      items: 'wikieditlinkcard',
      position: 'node',
      scope: 'node',
    });
    editor.on('SetContent NodeChange', () =>
      editor
        .getBody()
        .querySelectorAll('a.external-link-card')
        .forEach((node) => node.setAttribute('contenteditable', 'false')),
    );
    editor.on('dblclick', (event) => {
      const node = event.target.closest('a.external-link-card');
      if (node) {
        event.preventDefault();
        open(node);
      }
    });
  };
})();
