(() => {
  window.TxWikiEditorPlugins['a11y-checker'] = (editor, c) => {
    async function check({ silent = false, links = false } = {}) {
      const issues = [],
        body = editor.getBody();
      let last = 0;
      const add = (node, message) => issues.push({ node, message });
      for (const image of body.querySelectorAll('img'))
        if (!image.getAttribute('alt'))
          add(image, c.t('Falta texto alternativo en una imagen.', 'An image has no alt text.'));
      for (const frame of body.querySelectorAll('iframe'))
        if (!frame.getAttribute('title')?.trim())
          add(frame, c.t('Falta el título de un iframe.', 'An iframe has no title.'));
      for (const heading of body.querySelectorAll('h1,h2,h3,h4')) {
        const level = Number(heading.tagName[1]);
        if (last && level > last + 1)
          add(heading, c.t('Se omite un nivel de encabezado.', 'A heading level is skipped.'));
        last = level;
      }
      for (const link of body.querySelectorAll('a[href]'))
        if (/^(click here|here|read more|aquí|haz clic aquí)$/i.test(link.textContent.trim()))
          add(
            link,
            c.t('El enlace necesita un texto más descriptivo.', 'A link needs more descriptive text.'),
          );
      for (const node of body.querySelectorAll('[data-callout="custom"][data-color]')) {
        const color = node.dataset.color;
        if (!/^#[a-f0-9]{6}$/i.test(color)) continue;
        const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255),
          lum = rgb
            .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0),
          contrast = document.body.classList.contains('light') ? 1.05 / (lum + 0.05) : (lum + 0.05) / 0.05;
        if (contrast < 4.5)
          add(
            node,
            c.t(
              'El color personalizado tiene poco contraste; la vista pública lo ajustará.',
              'The custom color has low contrast; the public view will adjust it.',
            ),
          );
      }
      if (links) {
        try {
          const pages = await c.api('/api/admin/pages'),
            slugs = new Set((pages.pages || []).map((page) => page.slug)),
            external = [];
          for (const node of body.querySelectorAll('a[href]')) {
            let url;
            try {
              url = new URL(node.getAttribute('href'), location.href);
            } catch {
              continue;
            }
            if (url.origin === location.origin) {
              const slug = decodeURIComponent(url.pathname).split('/').filter(Boolean).pop();
              if (
                slug &&
                !url.pathname.startsWith('/attachments/') &&
                !url.pathname.startsWith('/admin') &&
                !slugs.has(slug)
              )
                add(node, c.t('No se encontró la página enlazada.', 'The linked page was not found.'));
            } else if (/^https?:$/.test(url.protocol)) external.push({ node, url: url.href });
          }
          if (external.length) {
            const result = await c.api(c.endpoints?.linkCheck || '/api/admin/editor/check-links', {
              method: 'POST',
              body: JSON.stringify({ links: external.slice(0, 20).map((item) => item.url) }),
            });
            for (const item of result.results || [])
              if (item.state === 'broken')
                for (const link of external.filter((link) => link.url === item.url))
                  add(link.node, c.t('Enlace roto', 'Broken link') + ' (' + item.status + ')');
          }
        } catch {
          issues.push({
            node: body,
            message: c.t('No se pudieron comprobar todos los enlaces.', 'Some links could not be checked.'),
          });
        }
      }
      editor.wikiAccessibilityIssues = issues;
      if (silent) return issues;
      const root = document.createElement('div');
      if (!issues.length)
        root.textContent = c.t(
          'No se detectaron problemas en estas comprobaciones.',
          'These checks found no issues.',
        );
      for (const issue of issues) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary-button wiki-a11y-item';
        button.textContent = issue.message;
        button.onclick = () => {
          TxDialog.close();
          editor.focus();
          editor.selection.select(issue.node, true);
          issue.node.scrollIntoView({ block: 'center' });
        };
        root.append(button);
      }
      await TxDialog.fire({
        title: c.t('Accesibilidad y enlaces', 'Accessibility and links'),
        html: root,
        confirmButtonText: c.t('Cerrar', 'Close'),
      });
      return issues;
    }
    editor.wikiCheckA11y = check;
    c.add('wikia11y', c.t('Accesibilidad y enlaces', 'Accessibility and links'), 'accessibility-check', () =>
      check({ links: true }),
    );
  };
})();
