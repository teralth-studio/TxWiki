(() => {
  window.TxWikiEditorPlugins['card-grid'] = (editor, c) => {
    const { t, add, selected, replace, dialog, select } = c;
    add('wikicardgrid', t('Cuadrícula de tarjetas', 'Card grid'), 'wiki-card-grid', () => {
      const node = selected('.wiki-card-grid');
      dialog(
        t('Cuadrícula de tarjetas', 'Card grid'),
        [select('columns', t('Columnas', 'Columns'), ['2', '3', '4'])],
        { columns: node?.dataset.columns || '2' },
        (data) => {
          if (!['2', '3', '4'].includes(data.columns)) throw Error('Invalid column count.');
          replace(
            node,
            '<div class="wiki-card-grid" data-columns="' +
              data.columns +
              '">' +
              (node?.innerHTML || '<div><p></p></div><div><p></p></div>') +
              '</div>',
          );
        },
      );
    });
  };
})();
