(() => {
  window.TxWikiEditorPlugins['code-tabs'] = (editor, c) => {
    const { t, esc, add, selected, replace, select, input, check, textarea } = c;
    const languages = [
      'text',
      'yaml',
      'json',
      'java',
      'javascript',
      'typescript',
      'python',
      'php',
      'c',
      'cpp',
      'csharp',
      'go',
      'rust',
      'kotlin',
      'sql',
      'html',
      'css',
      'bash',
      'xml',
      'markdown',
      'lua',
      'diff',
      'ruby',
      'swift',
      'docker',
      'ini',
      'toml',
    ];
    const open = (node = null) => {
      let files = node
        ? [...node.querySelectorAll(':scope > .wiki-code-file')].map((file) => ({
            id: file.id || '',
            filename: file.dataset.filename || '',
            language: file.dataset.language || 'text',
            code: file.querySelector('pre')?.textContent || '',
            numbers: file.dataset.lineNumbers === 'true',
            highlight: file.dataset.highlight || '',
            collapse: file.dataset.collapsed || 'auto',
            wrap: file.dataset.wrap || 'auto',
          }))
        : [
            {
              filename: '',
              language: 'text',
              code: '',
              numbers: false,
              highlight: '',
              collapse: 'auto',
              wrap: 'auto',
            },
          ];
      if (!files.length)
        files = [
          {
            filename: '',
            language: 'text',
            code: node?.textContent || '',
            numbers: false,
            highlight: '',
            collapse: 'auto',
            wrap: 'auto',
          },
        ];
      let current = 0;
      const read = (api) => {
        const data = api.getData();
        files = files.map((file, index) =>
          Object.fromEntries(Object.keys(file).map((key) => [key, data['f' + index + key] ?? file[key]])),
        );
      };
      const config = () => ({
        title: t('Archivos de código', 'Code files'),
        size: 'large',
        body: {
          type: 'tabpanel',
          tabs: files.map((file, index) => ({
            name: 'file' + index,
            title: file.filename || t('Archivo', 'File') + ' ' + (index + 1),
            items: [
              input('f' + index + 'filename', t('Nombre del archivo', 'File name')),
              select('f' + index + 'language', t('Lenguaje', 'Language'), languages),
              textarea('f' + index + 'code', t('Código', 'Code')),
              check('f' + index + 'numbers', t('Números de línea', 'Line numbers')),
              input('f' + index + 'highlight', t('Líneas destacadas (3-5,8)', 'Highlighted lines (3-5,8)')),
              select('f' + index + 'collapse', t('Plegado inicial', 'Initially collapsed'), [
                { value: 'auto', text: 'Auto' },
                { value: 'true', text: t('Plegado', 'Collapsed') },
                { value: 'false', text: t('Expandido', 'Expanded') },
              ]),
              select('f' + index + 'wrap', t('Ajuste de líneas', 'Line wrapping'), [
                { value: 'auto', text: 'Auto' },
                { value: 'true', text: t('Activado', 'On') },
                { value: 'false', text: t('Desactivado', 'Off') },
              ]),
            ],
          })),
        },
        initialData: Object.fromEntries(
          files.flatMap((file, index) =>
            Object.entries(file).map(([key, value]) => ['f' + index + key, value]),
          ),
        ),
        buttons: [
          { type: 'custom', name: 'add', text: t('Añadir archivo', 'Add file') },
          { type: 'custom', name: 'remove', text: t('Quitar archivo', 'Remove file') },
          { type: 'cancel', text: t('Cancelar', 'Cancel') },
          { type: 'submit', text: t('Guardar', 'Save'), primary: true },
        ],
        onTabChange: (_api, details) => {
          current = Number(details.newTabName.slice(4));
        },
        onAction: (api, event) => {
          read(api);
          if (event.name === 'add' && files.length < 30) {
            files.push({
              filename: '',
              language: 'text',
              code: '',
              numbers: false,
              highlight: '',
              collapse: 'auto',
              wrap: 'auto',
            });
            current = files.length - 1;
          }
          if (event.name === 'remove' && files.length > 1) {
            files.splice(current, 1);
            current = Math.max(0, current - 1);
          }
          const target = current;
          api.redial(config());
          current = target;
          api.showTab('file' + target);
        },
        onSubmit: (api) => {
          read(api);
          if (
            files.reduce((size, file) => size + file.code.length, 0) > 1024 * 1024 ||
            files.some(
              (file) =>
                file.code.split('\n').length > 20000 ||
                !languages.includes(file.language) ||
                !TxWikiBlockSchema.valid('data-highlight', file.highlight),
            )
          ) {
            editor.windowManager.alert(
              t(
                'Revisa el tamaño del código y las líneas destacadas.',
                'Check the code size and highlighted lines.',
              ),
            );
            return;
          }
          const html = files
            .map(
              (file) =>
                '<div' +
                (TxWikiBlockSchema.valid('id', file.id) ? ' id="' + esc(file.id) + '"' : '') +
                ' class="wiki-code-file" data-filename="' +
                esc(TxWikiBlockSchema.filename(file.filename, file.language)) +
                '" data-language="' +
                file.language +
                '" data-collapsed="' +
                file.collapse +
                '" data-wrap="' +
                file.wrap +
                '" data-line-numbers="' +
                file.numbers +
                '" data-highlight="' +
                esc(file.highlight) +
                '"><p class="wiki-code-label">' +
                esc(TxWikiBlockSchema.filename(file.filename, file.language)) +
                '</p><pre class="language-' +
                file.language +
                '"><code class="language-' +
                file.language +
                '">' +
                esc(file.code) +
                '</code></pre></div>',
            )
            .join('');
          replace(node, '<div class="wiki-code-group">' + html + '</div>');
          api.close();
        },
      });
      editor.windowManager.open(config());
    };
    add('wikicode', t('Archivos de código', 'Code files'), 'sourcecode', () => open());
    add('wikieditcode', t('Editar código', 'Edit code files'), 'edit-block', () =>
      open(selected('.wiki-code-group')),
    );
    editor.ui.registry.addContextToolbar('wikiCodeFiles', {
      predicate: (node) => node.matches('.wiki-code-group'),
      items: 'wikieditcode',
      position: 'node',
      scope: 'node',
    });
    editor.on('SetContent NodeChange', () =>
      editor
        .getBody()
        .querySelectorAll('.wiki-code-group')
        .forEach((node) => node.setAttribute('contenteditable', 'false')),
    );
    editor.on('dblclick', (event) => {
      const node = event.target.closest('.wiki-code-group');
      if (node) open(node);
    });
  };
})();
