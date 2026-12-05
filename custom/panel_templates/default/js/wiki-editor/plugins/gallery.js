(() => {
  window.TxWikiEditorPlugins.gallery = (editor, c) =>
    c.add('wikigallery', c.t('Galería', 'Gallery'), 'gallery', () => {
      const node = c.selected('.wiki-gallery');
      c.dialog(
        c.t('Galería', 'Gallery'),
        [
          c.select('layout', c.t('Diseño', 'Layout'), ['grid', 'carousel']),
          c.textarea(
            'images',
            c.t(
              'Una imagen por línea: URL | texto alternativo | pie',
              'One image per line: URL | alt text | caption',
            ),
          ),
        ],
        {
          layout: node?.dataset.gallery || 'grid',
          images: node
            ? [...node.querySelectorAll('img')]
                .map((img) =>
                  [
                    img.getAttribute('src'),
                    img.alt,
                    img.closest('figure')?.querySelector('figcaption')?.textContent || '',
                  ].join(' | '),
                )
                .join('\n')
            : '',
        },
        (data) => {
          const images = data.images.split('\n').filter((line) => line.trim());
          if (!images.length || images.length > 50) throw Error('Use 1–50 images.');
          const html = images
            .map((line) => {
              const [raw, alt = '', caption = ''] = line.split('|').map((value) => value.trim()),
                url = c.safeUrl(raw);
              if (!/^https?:/.test(url) || !alt)
                throw Error('Every image needs a valid HTTP/HTTPS URL and alt text.');
              return (
                '<figure><img src="' +
                c.esc(url) +
                '" alt="' +
                c.esc(alt) +
                '" loading="lazy"><figcaption>' +
                c.esc(caption) +
                '</figcaption></figure>'
              );
            })
            .join('');
          c.replace(
            node,
            '<section class="wiki-gallery" data-gallery="' +
              (data.layout === 'carousel' ? 'carousel' : 'grid') +
              '">' +
              html +
              '</section>',
          );
        },
      );
    });
})();
