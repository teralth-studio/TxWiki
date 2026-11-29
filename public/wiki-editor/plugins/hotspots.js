(() => {
  window.TxWikiEditorPlugins.hotspots = (editor, c) =>
    c.add('wikihotspots', c.t('Puntos en imagen', 'Image hotspots'), 'pin', () => {
      const node = c.selected('.wiki-hotspots'),
        id = 'wiki-hotspot-editor-' + Math.random().toString(36).slice(2);
      const paint = (api, event = { name: 'url' }) => {
        if (!['url', 'points', 'alt'].includes(event.name)) return;
        const host = document.getElementById(id),
          data = api.getData(),
          url = c.safeUrl(data.url);
        if (!host || !/^https?:/.test(url)) return;
        host.replaceChildren();
        host.style.position = 'relative';
        const image = document.createElement('img');
        image.src = url;
        image.alt = data.alt || '';
        image.style.width = '100%';
        host.append(image);
        const lines = () =>
          api
            .getData()
            .points.split('\n')
            .filter((line) => line.trim());
        const update = (index, x, y, point) => {
          const entries = lines(),
            parts = entries[index].split('|');
          parts[0] = Math.max(0, Math.min(100, x)).toFixed(2);
          parts[1] = Math.max(0, Math.min(100, y)).toFixed(2);
          entries[index] = parts.join(' | ');
          api.setData({ points: entries.join('\n') });
          point.style.left = parts[0] + '%';
          point.style.top = parts[1] + '%';
        };
        const marker = (line, index) => {
          const [x, y] = line.split('|').map(Number);
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          const point = document.createElement('button');
          point.type = 'button';
          point.className = 'secondary-button';
          point.textContent = String(index + 1);
          point.setAttribute('aria-label', c.t('Punto', 'Point') + ' ' + (index + 1));
          point.style.cssText =
            'position:absolute;transform:translate(-50%,-50%);border-radius:50%;width:28px;height:28px;padding:0;touch-action:none;';
          point.style.left = Math.max(0, Math.min(100, x)) + '%';
          point.style.top = Math.max(0, Math.min(100, y)) + '%';
          host.append(point);
          let dragging = false;
          point.onpointerdown = (event) => {
            event.preventDefault();
            dragging = true;
            point.setPointerCapture(event.pointerId);
          };
          point.onpointerup = () => (dragging = false);
          point.onpointercancel = () => (dragging = false);
          point.onpointermove = (event) => {
            if (!dragging) return;
            const box = image.getBoundingClientRect();
            if (box.width && box.height)
              update(
                index,
                ((event.clientX - box.left) / box.width) * 100,
                ((event.clientY - box.top) / box.height) * 100,
                point,
              );
          };
          point.onkeydown = (event) => {
            const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
              event.key
            ];
            if (!direction) return;
            event.preventDefault();
            const [currentX, currentY] = lines()[index].split('|').map(Number);
            update(index, currentX + direction[0], currentY + direction[1], point);
          };
        };
        image.onclick = (event) => {
          const entries = lines(),
            box = image.getBoundingClientRect();
          if (entries.length >= 30 || !box.width || !box.height) return;
          const line =
            (((event.clientX - box.left) / box.width) * 100).toFixed(2) +
            ' | ' +
            (((event.clientY - box.top) / box.height) * 100).toFixed(2) +
            ' | ' +
            c.t('Punto', 'Point') +
            ' ' +
            (entries.length + 1);
          entries.push(line);
          api.setData({ points: entries.join('\n') });
          marker(line, entries.length - 1);
        };
        lines().forEach(marker);
      };
      const dialog = c.dialog(
        c.t('Puntos en imagen', 'Image hotspots'),
        [
          c.input('url', c.t('Imagen', 'Image')),
          c.input('alt', c.t('Texto alternativo', 'Alt text')),
          c.textarea(
            'points',
            c.t('Un punto por línea: X% | Y% | explicación', 'One point per line: X% | Y% | explanation'),
          ),
          {
            type: 'htmlpanel',
            html: '<div id="' + id + '" class="wiki-hotspot-editor" aria-label="Image hotspot editor"></div>',
          },
        ],
        {
          url: node?.querySelector('img')?.src || '',
          alt: node?.querySelector('img')?.alt || '',
          points: node
            ? [...node.querySelectorAll('[data-hotspot-x]')]
                .map((point) =>
                  [point.dataset.hotspotX, point.dataset.hotspotY, point.textContent].join(' | '),
                )
                .join('\n')
            : '',
        },
        (data) => {
          const url = c.safeUrl(data.url);
          if (!/^https?:/.test(url) || !data.alt) throw Error('Enter a valid image URL and alt text.');
          const points = data.points.split('\n').filter((line) => line.trim());
          if (points.length > 30) throw Error('Use no more than 30 points.');
          const html = points
            .map((line) => {
              const [x, y, text] = line.split('|').map((value) => value.trim());
              if (![x, y].every((value) => Number(value) >= 0 && Number(value) <= 100) || !text)
                throw Error('Use coordinates from 0 to 100 and an explanation.');
              return (
                '<span data-hotspot-x="' +
                Number(x) +
                '" data-hotspot-y="' +
                Number(y) +
                '">' +
                c.esc(text.slice(0, 1000)) +
                '</span>'
              );
            })
            .join('');
          c.replace(
            node,
            '<figure class="wiki-hotspots"><img src="' +
              c.esc(url) +
              '" alt="' +
              c.esc(data.alt) +
              '" loading="lazy">' +
              html +
              '</figure>',
          );
        },
        {
          onChange: paint,
        },
      );
      queueMicrotask(() => paint(dialog));
    });
})();
