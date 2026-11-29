(() => {
  window.TxWikiEditorPlugins['before-after'] = (editor, c) =>
    c.add('wikicompare', c.t('Antes y después', 'Before / after'), 'image', () => {
      const node = c.selected('.wiki-before-after'),
        images = node?.querySelectorAll('img');
      c.dialog(
        c.t('Antes y después', 'Before / after'),
        [
          c.input('before', c.t('Imagen anterior', 'Before image')),
          c.input('beforeAlt', c.t('Texto alternativo anterior', 'Before alt text')),
          c.input('after', c.t('Imagen posterior', 'After image')),
          c.input('afterAlt', c.t('Texto alternativo posterior', 'After alt text')),
        ],
        {
          before: images?.[0]?.src || '',
          after: images?.[1]?.src || '',
          beforeAlt: images?.[0]?.alt || '',
          afterAlt: images?.[1]?.alt || '',
        },
        (data) => {
          const before = c.safeUrl(data.before),
            after = c.safeUrl(data.after);
          if (!/^https?:/.test(before) || !/^https?:/.test(after) || !data.beforeAlt || !data.afterAlt)
            throw Error('Both images need valid URLs and alt text.');
          c.replace(
            node,
            '<figure class="wiki-before-after"><img src="' +
              c.esc(before) +
              '" alt="' +
              c.esc(data.beforeAlt) +
              '" loading="lazy"><img src="' +
              c.esc(after) +
              '" alt="' +
              c.esc(data.afterAlt) +
              '" loading="lazy"></figure>',
          );
        },
      );
    });
})();
