(() => {
  window.TxWikiEditorPlugins['iframe-embed'] = (editor, c) => {
    if (!c.capabilities?.iframe) return;
    c.add('wikiiframe', c.t('Contenido incrustado', 'Iframe embed'), 'embed', () => {
      const node = c.selected('iframe'),
        policy = c.iframePolicy || {};
      c.dialog(
        c.t('Contenido incrustado', 'Iframe embed'),
        [
          c.textarea('url', c.t('URL o código iframe', 'URL or iframe code')),
          c.input('title', c.t('Título', 'Title')),
          c.select('ratio', c.t('Proporción', 'Aspect ratio'), ['16:9', '4:3', '1:1', 'custom']),
          c.input('width', c.t('Ancho', 'Width')),
          c.input('height', c.t('Alto', 'Height')),
        ],
        {
          url: node?.getAttribute('src') || '',
          title: node?.getAttribute('title') || '',
          ratio: '16:9',
          width: '960',
          height: '540',
        },
        (data) => {
          let raw = data.url.trim();
          if (raw.startsWith('<'))
            raw =
              new DOMParser()
                .parseFromString(raw, 'text/html')
                .querySelector('iframe')
                ?.getAttribute('src') || '';
          let url;
          try {
            url = new URL(raw);
          } catch {
            throw Error('Invalid embed URL.');
          }
          if (
            url.protocol !== 'https:' ||
            url.username ||
            url.password ||
            (url.port && url.port !== '443') ||
            url.hostname.endsWith('.') ||
            (policy.mode !== 'any' && !(policy.allowedDomains || []).includes(url.hostname))
          )
            throw Error(
              c.t(
                'El dominio no está permitido para contenido incrustado.',
                'This domain is not allowed for embeds.',
              ),
            );
          if (!data.title.trim())
            throw Error(c.t('Escribe un título accesible.', 'Enter an accessible title.'));
          const ratios = { '16:9': [960, 540], '4:3': [800, 600], '1:1': [600, 600] },
            size = ratios[data.ratio] || [Number(data.width), Number(data.height)];
          if (size.some((value) => !Number.isInteger(value) || value < 1 || value > 4096))
            throw Error('Use dimensions from 1 to 4096.');
          c.replace(
            node?.closest('.wiki-iframe') || node,
            '<figure class="wiki-iframe"><iframe src="' +
              c.esc(url.href) +
              '" title="' +
              c.esc(data.title.trim().slice(0, 200)) +
              '" width="' +
              size[0] +
              '" height="' +
              size[1] +
              '" loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="no-referrer" allowfullscreen></iframe><figcaption><a href="' +
              c.esc(url.href) +
              '" target="_blank" rel="noopener noreferrer">' +
              c.esc(data.title.trim()) +
              '</a></figcaption></figure>',
          );
        },
      );
    });
  };
})();
