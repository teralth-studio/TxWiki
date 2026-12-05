(() => {
  window.TxWikiEditorPlugins['api-endpoint'] = (editor, c) => {
    const { t, esc, add, selected, replace, dialog, input, select, check, preserved } = c;
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
    const sections = [
      ['description', t('Descripción', 'Description')],
      ['auth', t('Autenticación y cabeceras', 'Authentication and headers')],
      ['parameters', t('Parámetros', 'Parameters')],
      ['request', t('Cuerpo de la solicitud', 'Request body')],
      ['responses', t('Respuestas', 'Responses')],
      ['examples', t('Ejemplos', 'Examples')],
    ];
    const code = (language, text) =>
      '<div class="wiki-code-group"><div class="wiki-code-file" data-language="' +
      language +
      '" data-collapsed="auto" data-wrap="auto"><pre><code class="language-' +
      language +
      '">' +
      esc(text) +
      '</code></pre></div></div>';
    const section = (key, label) =>
      '<section class="wiki-api-section"><h3>' +
      esc(label) +
      '</h3>' +
      (key === 'request'
        ? code('json', '{}')
        : key === 'responses'
          ? '<p><span class="wiki-http-status" data-status="200">200</span></p>' + code('json', '{}')
          : key === 'examples'
            ? code('bash', 'curl https://example.com/api')
            : '<p></p>') +
      '</section>';
    function markup(data, body = '') {
      if (
        !methods.includes(data.method) ||
        !TxWikiBlockSchema.valid('data-path', data.path) ||
        (data.base && !TxWikiBlockSchema.valid('data-base-url', data.base))
      )
        throw Error(t('Revisa el método, la ruta y la URL base.', 'Check the method, path and base URL.'));
      return (
        '<details class="wiki-api" data-method="' +
        data.method +
        '" data-path="' +
        esc(data.path) +
        '"' +
        (data.base ? ' data-base-url="' + esc(data.base) + '"' : '') +
        ' data-open="' +
        data.expanded +
        '"' +
        (data.expanded ? ' open' : '') +
        '><summary><span class="wiki-api-method">' +
        data.method +
        '</span><code class="wiki-api-path">' +
        esc(data.path) +
        '</code><strong class="wiki-api-title">' +
        esc(data.title.slice(0, 150)) +
        '</strong></summary><div class="wiki-api-body">' +
        body +
        '</div></details>'
      );
    }
    const open = (editing = false) => {
      const node = editing ? selected('.wiki-api') : null;
      dialog(
        t('Endpoint de API', 'API endpoint'),
        [
          select('method', t('Método', 'Method'), methods),
          input('path', t('Ruta', 'Path')),
          input('base', t('URL base', 'Base URL')),
          input('title', t('Título', 'Title')),
          check('expanded', t('Abierto por defecto', 'Open by default')),
          ...sections.map(([key, label]) => check(key, label)),
        ],
        {
          method: node?.dataset.method || 'GET',
          path: node?.dataset.path || '/api/example',
          base: node?.dataset.baseUrl || '',
          title: node?.querySelector('.wiki-api-title')?.textContent || '',
          expanded: node?.dataset.open !== 'false',
          ...Object.fromEntries(sections.map(([key]) => [key, false])),
        },
        (data) => {
          const body =
            preserved(node, ':scope > .wiki-api-body', '') +
            sections
              .filter(([key]) => data[key])
              .map(([key, label]) => section(key, label))
              .join('');
          replace(node, markup(data, body || '<p></p>'));
        },
      );
    };
    add('wikiapi', t('Endpoint de API', 'API endpoint'), 'code-sample', () => open());
    add('wikieditapi', t('Editar endpoint', 'Edit endpoint'), 'edit-block', () => open(true));
    editor.ui.registry.addContextToolbar('wikiApi', {
      predicate: (node) => node.matches('.wiki-api'),
      items: 'wikieditapi wikiopenapi',
      position: 'node',
      scope: 'node',
    });
    editor.on('SetContent NodeChange', () =>
      editor
        .getBody()
        .querySelectorAll('.wiki-api > summary')
        .forEach((node) => node.setAttribute('contenteditable', 'false')),
    );
    c.apiMarkup = markup;
  };
})();
