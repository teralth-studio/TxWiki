(() => {
  let loading;
  const loadYaml = () =>
    (loading ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/yaml/yaml.min.js';
      script.onload = () => resolve(window.TxYaml);
      script.onerror = () => {
        loading = null;
        reject(Error('Could not load the YAML parser.'));
      };
      document.head.append(script);
    }));
  window.TxWikiEditorPlugins.openapi = (editor, c) => {
    const { t, esc, add, textarea } = c;
    const parse = async (text) => {
      if (!text.trim() || new TextEncoder().encode(text).length > 1024 * 1024)
        throw Error(
          t('Usa un archivo JSON o YAML de hasta 1 MB.', 'Use a JSON or YAML file no larger than 1 MB.'),
        );
      const yaml = await loadYaml();
      const doc = yaml.parseDocument(text, {
        uniqueKeys: true,
        maxAliasCount: 0,
        schema: 'core',
        strict: true,
      });
      if (doc.errors.length) throw Error('Invalid JSON or YAML.');
      const spec = doc.toJS({ maxAliasCount: 0 });
      let nodes = 0;
      const visit = (value, depth) => {
        if (++nodes > 50000 || depth > 50) throw Error('The specification is too complex.');
        if (!value || typeof value !== 'object') return;
        for (const [key, item] of Object.entries(value)) {
          if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('Unsafe object key.');
          if (key === '$ref' && (typeof item !== 'string' || !item.startsWith('#/')))
            throw Error('Remote references are not allowed.');
          visit(item, depth + 1);
        }
      };
      visit(spec, 0);
      if (!/^3\.\d/.test(String(spec?.openapi || '')) && !/^2\.0$/.test(String(spec?.swagger || '')))
        throw Error('Use OpenAPI 3.x or Swagger 2.0.');
      const result = [];
      for (const [path, operations] of Object.entries(spec.paths || {})) {
        if (!TxWikiBlockSchema.valid('data-path', path) || !operations || typeof operations !== 'object')
          continue;
        for (const [method, operation] of Object.entries(operations)) {
          if (
            !['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method) ||
            !operation ||
            typeof operation !== 'object'
          )
            continue;
          if (result.length >= 200) throw Error('Import at most 200 endpoints at a time.');
          result.push({
            method: method.toUpperCase(),
            path,
            title: String(operation.summary || '').slice(0, 150),
            description: String(operation.description || '').slice(0, 20000),
            tag: String(operation.tags?.[0] || 'General').slice(0, 100),
            responses: Object.entries(operation.responses || {})
              .filter(([status]) => /^[1-5]\d{2}$/.test(status))
              .slice(0, 20)
              .map(([status, response]) => ({
                status,
                description: String(response?.description || '').slice(0, 1000),
              })),
          });
        }
      }
      if (!result.length) throw Error('No supported endpoints were found.');
      return result;
    };
    editor.wikiParseOpenApi = parse;
    add('wikiopenapi', t('Importar OpenAPI', 'Import OpenAPI'), 'upload-from-device', () => {
      let active = true,
        input;
      const fileMarkup =
        '<label class="wiki-openapi-upload">' +
        esc(t('Archivo JSON o YAML', 'JSON or YAML file')) +
        '<input type="file" accept=".json,.yaml,.yml,application/json,text/yaml" data-wiki-openapi-file></label>';
      const loadFile = () => {
        input = document.querySelector('[data-wiki-openapi-file]');
        if (input)
          input.onchange = async () => {
            const file = input.files[0];
            if (!file) return;
            if (file.size > 1024 * 1024) {
              editor.windowManager.alert('The file must be no larger than 1 MB.');
              return;
            }
            try {
              const text = await file.text();
              if (active) dialog.setData({ source: text });
            } catch {
              if (active) editor.windowManager.alert('Could not read the file.');
            }
          };
      };
      const dialog = editor.windowManager.open({
        title: t('Importar OpenAPI', 'Import OpenAPI'),
        size: 'large',
        body: {
          type: 'panel',
          items: [
            { type: 'htmlpanel', html: fileMarkup },
            textarea('source', t('JSON o YAML', 'JSON or YAML')),
          ],
        },
        initialData: { source: '' },
        buttons: [
          { type: 'cancel', text: t('Cancelar', 'Cancel') },
          { type: 'submit', text: t('Continuar', 'Continue'), primary: true },
        ],
        onClose: () => {
          active = false;
        },
        onSubmit: async (api) => {
          api.block(t('Validando', 'Validating'));
          try {
            const endpoints = await parse(api.getData().source);
            if (!active) return;
            api.close();
            const groups = [...new Set(endpoints.map((item) => item.tag))];
            editor.windowManager.open({
              title: t('Seleccionar endpoints', 'Select endpoints'),
              size: 'large',
              body: {
                type: 'tabpanel',
                tabs: groups.map((tag, index) => ({
                  name: 'tag' + index,
                  title: tag,
                  items: endpoints
                    .map((item, i) => ({ ...item, i }))
                    .filter((item) => item.tag === tag)
                    .map((item) => ({
                      type: 'checkbox',
                      name: 'endpoint' + item.i,
                      label: item.method + ' ' + item.path + (item.title ? ' — ' + item.title : ''),
                    })),
                })),
              },
              initialData: Object.fromEntries(endpoints.map((_item, index) => ['endpoint' + index, true])),
              buttons: [
                { type: 'cancel', text: t('Cancelar', 'Cancel') },
                { type: 'submit', text: t('Importar', 'Import'), primary: true },
              ],
              onSubmit: (choice) => {
                const selected = endpoints.filter((_item, index) => choice.getData()['endpoint' + index]);
                editor.undoManager.transact(() =>
                  editor.insertContent(
                    selected
                      .map((item) =>
                        c.apiMarkup(
                          { ...item, base: '', expanded: true },
                          '<p>' +
                            esc(item.description) +
                            '</p>' +
                            item.responses
                              .map(
                                (response) =>
                                  '<section class="wiki-api-section"><h3><span class="wiki-http-status" data-status="' +
                                  response.status +
                                  '">' +
                                  response.status +
                                  '</span></h3><p>' +
                                  esc(response.description) +
                                  '</p></section>',
                              )
                              .join(''),
                        ),
                      )
                      .join('') + '<p></p>',
                  ),
                );
                choice.close();
                editor.dispatch('change');
              },
            });
          } catch (error) {
            if (active) {
              api.unblock();
              editor.windowManager.alert(error.message);
            }
          }
        },
      });
      loadFile();
    });
  };
})();
