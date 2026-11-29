(() => {
  window.TxWikiEditorPlugins.variables = (editor, c) =>
    c.add('wikivariables', c.t('Variables', 'Variables'), 'template', () => {
      const node = c.selected('.wiki-variables');
      c.dialog(
        c.t('Variables', 'Variables'),
        [
          c.textarea(
            'definitions',
            c.t(
              'Una variable por línea: nombre | valor inicial | descripción',
              'One variable per line: name | default value | description',
            ),
          ),
        ],
        {
          definitions: node
            ? [...node.querySelectorAll('[data-variable]')]
                .map((item) =>
                  [item.dataset.variable, item.dataset.default || '', item.textContent].join(' | '),
                )
                .join('\n')
            : '',
        },
        (data) => {
          const lines = data.definitions.split('\n').filter((line) => line.trim());
          if (lines.length > 50) throw Error('Use no more than 50 variables.');
          const used = new Set();
          const html = lines
            .map((line) => {
              const [name, value = '', description = ''] = line.split('|').map((part) => part.trim());
              if (!TxWikiBlockSchema.valid('data-variable', name) || used.has(name) || value.length > 500)
                throw Error('Use unique variable names and defaults of up to 500 characters.');
              used.add(name);
              return (
                '<p data-variable="' +
                c.esc(name) +
                '" data-default="' +
                c.esc(value) +
                '">' +
                c.esc(description.slice(0, 1000)) +
                '</p>'
              );
            })
            .join('');
          c.replace(
            node,
            '<section class="wiki-variables"><h3>' +
              c.esc(c.t('Variables', 'Variables')) +
              '</h3>' +
              html +
              '</section>',
          );
        },
      );
    });
})();
