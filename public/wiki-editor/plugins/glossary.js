(() => {
  window.TxWikiEditorPlugins.glossary = (editor, c) =>
    c.add('wikiglossary', c.t('Definición', 'Glossary term'), 'help', () => {
      const node = c.selected('[data-glossary]');
      c.dialog(
        c.t('Definición', 'Glossary term'),
        [c.input('term', c.t('Término', 'Term')), c.textarea('definition', c.t('Definición', 'Definition'))],
        {
          term: node?.textContent || editor.selection.getContent({ format: 'text' }),
          definition: node?.dataset.glossary || '',
        },
        (data) => {
          if (!TxWikiBlockSchema.valid('data-glossary', data.definition))
            throw Error(
              c.t(
                'Escribe una definición de hasta 1000 caracteres.',
                'Enter a definition of up to 1000 characters.',
              ),
            );
          c.replace(
            node,
            '<span data-glossary="' +
              c.esc(data.definition) +
              '">' +
              c.esc(data.term.slice(0, 200)) +
              '</span>',
          );
        },
      );
    });
})();
