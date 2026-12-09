(() => {
  window.TxWikiEditorPlugins.callout = (editor, c) => {
    const { t, esc, add, selected, replace, dialog, input, select, check, preserved } = c;
    const types = ['success', 'info', 'warning', 'error', 'custom'];
    const icons = [
      'circle-info',
      'circle-check',
      'triangle-exclamation',
      'circle-xmark',
      'bell',
      'lightbulb',
      'flag',
      'star',
      'book',
      'shield',
      'circle-question',
    ];
    const labels = {
      success: t('Éxito', 'Success'),
      info: t('Información', 'Info'),
      warning: t('Advertencia', 'Warning'),
      error: t('Error', 'Error'),
      custom: t('Personalizado', 'Custom'),
    };
    const defaults = {
      success: { color: '#16a34a', icon: 'circle-check' },
      info: { color: '#3b82f6', icon: 'circle-info' },
      warning: { color: '#ca8a04', icon: 'triangle-exclamation' },
      error: { color: '#dc2626', icon: 'circle-xmark' },
    };
    function save(data, node = null) {
      if (!types.includes(data.type) || !icons.includes(data.icon) || !/^#[0-9a-f]{6}$/i.test(data.color))
        throw Error(t('Revisa el tipo, el color y el icono.', 'Check the type, color and icon.'));
      const body = preserved(node, '.hint-body');
      const title = '<strong class="wiki-callout-title">' + esc(data.title.slice(0, 150)) + '</strong>';
      const attrs =
        ' class="hint wiki-callout ' +
        data.type +
        '" data-callout="' +
        data.type +
        '" data-color="' +
        data.color +
        '" data-icon="fa-' +
        data.icon +
        '"';
      const head = '<i class="hint-icon fa-solid fa-' + data.icon + '" aria-hidden="true"></i>' + title;
      replace(
        node,
        data.collapsible
          ? '<details' +
              attrs +
              ' data-open="' +
              data.expanded +
              '"' +
              (data.expanded ? ' open' : '') +
              '><summary>' +
              head +
              '</summary><div class="hint-body">' +
              body +
              '</div></details>'
          : '<div' +
              attrs +
              '><div class="wiki-callout-heading">' +
              head +
              '</div><div class="hint-body">' +
              body +
              '</div></div>',
      );
    }
    function open(type, editing = false) {
      const node = editing ? selected('[data-callout],.hint') : null;
      const kind = node?.dataset.callout || type;
      let iconChoices = icons;
      const titleNode = node?.querySelector('.wiki-callout-title');
      const initial = {
        type: kind,
        title: titleNode?.textContent || labels[kind],
        color: node?.dataset.color || '#6366f1',
        icon: (node?.dataset.icon || 'fa-circle-info').slice(3),
        search: '',
        collapsible: node?.tagName === 'DETAILS',
        expanded: node?.dataset.open === 'true',
      };
      const items = () => [
        select(
          'type',
          t('Tipo', 'Type'),
          types.map((value) => ({ value, text: labels[value] })),
        ),
        input('title', t('Título', 'Title')),
        { type: 'colorinput', name: 'color', label: t('Color personalizado', 'Custom color') },
        input('search', t('Buscar iconos', 'Search icons')),
        select('icon', t('Icono', 'Icon'), iconChoices),
        check('collapsible', t('Plegable', 'Collapsible')),
        check('expanded', t('Abierto por defecto', 'Open by default')),
      ];
      const config = {
        title: t('Editar aviso', 'Edit callout'),
        body: { type: 'panel', items: items() },
        buttons: [
          { type: 'cancel', text: t('Cancelar', 'Cancel') },
          { type: 'submit', text: t('Guardar', 'Save'), primary: true },
        ],
        initialData: initial,
        onSubmit: (api) => {
          try {
            save(api.getData(), node);
            api.close();
          } catch (error) {
            editor.windowManager.alert(error.message);
          }
        },
        onChange: (api, event) => {
          if (event.name !== 'search') return;
          const data = api.getData();
          iconChoices = icons.filter((icon) => icon.includes(data.search.toLowerCase()));
          if (!iconChoices.includes(data.icon)) iconChoices.unshift(data.icon);
          api.redial({ ...config, initialData: data, body: { type: 'panel', items: items() } });
          api.focus('search');
        },
      };
      editor.windowManager.open(config);
    }
    for (const kind of types.slice(0, 4))
      add(
        'wiki' + kind,
        labels[kind],
        { success: 'checkmark', info: 'info', warning: 'warning', error: 'cancel' }[kind],
        () =>
          save({
            type: kind,
            title: labels[kind],
            collapsible: false,
            expanded: false,
            ...defaults[kind],
          }),
      );
    add('wikicustomcallout', t('Aviso personalizado', 'Custom callout'), 'comment-add', () =>
      open('custom'),
    );
    add('wikieditcallout', t('Editar aviso', 'Edit callout'), 'edit-block', () => open('info', true));
    editor.ui.registry.addContextToolbar('wikiCallout', {
      predicate: (node) => node.matches('[data-callout],.hint'),
      items: 'wikieditcallout',
      position: 'selection',
      scope: 'node',
    });
    editor.on('dblclick', (event) => {
      if (event.target.closest('.wiki-callout-heading')) open('info', true);
    });
  };
})();
