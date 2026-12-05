(() => {
  window.TxWikiEditorPlugins['block-convert'] = (editor, c) => {
    const open = () => {
      const node = c.selected('p,blockquote,[data-callout],ul,ol');
      if (!node) return;
      c.dialog(
        c.t('Convertir bloque', 'Convert block'),
        [
          c.select('target', c.t('Convertir a', 'Convert to'), [
            'paragraph',
            'quote',
            'spoiler',
            'steps',
            'info',
            'warning',
          ]),
        ],
        { target: 'paragraph' },
        (data) => {
          const body = node.innerHTML;
          let html;
          if (data.target === 'paragraph') html = '<div>' + body + '</div>';
          if (data.target === 'quote') html = '<blockquote>' + body + '</blockquote>';
          if (data.target === 'spoiler')
            html =
              '<details class="wiki-spoiler"><summary>' +
              c.esc(c.t('Detalles', 'Details')) +
              '</summary><div>' +
              body +
              '</div></details>';
          if (data.target === 'steps') {
            const items = node.matches('ul,ol') ? [...node.children].map((child) => child.innerHTML) : [body];
            html =
              '<section class="wiki-steps">' +
              items
                .map(
                  (item, i) =>
                    '<section class="wiki-step"><h3>' +
                    c.esc(c.t('Paso', 'Step')) +
                    ' ' +
                    (i + 1) +
                    '</h3><div class="wiki-item-body">' +
                    item +
                    '</div></section>',
                )
                .join('') +
              '</section>';
          }
          if (['info', 'warning'].includes(data.target))
            html =
              '<div class="hint wiki-callout ' +
              data.target +
              '" data-callout="' +
              data.target +
              '"><div class="hint-body">' +
              body +
              '</div></div>';
          if (html) c.replace(node, html);
        },
      );
    };
    editor.wikiConvertBlock = open;
    c.add('wikiconvert', c.t('Convertir bloque', 'Convert block'), 'change-case', open);
  };
})();
