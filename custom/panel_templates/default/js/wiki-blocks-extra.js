(() => {
  'use strict';
  const libraries = {};
  let generatedId = 0;
  const uniqueId = (doc, prefix) => {
    let id;
    do id = prefix + '-' + ++generatedId;
    while (doc.getElementById(id));
    return id;
  };
  const load = (name, assetUrl) =>
    (libraries[name] ||= new Promise((resolve, reject) => {
      const globals = { math: 'TxWikiMath', diagram: 'TxWikiDiagram' };
      if (window[globals[name]]) return resolve(window[globals[name]]);
      const script = document.createElement('script'),
        url = '/vendor/wiki/' + name + '.min.js';
      script.src = assetUrl ? assetUrl(url) : typeof localAssetUrl === 'function' ? localAssetUrl(url) : url;
      script.onload = () => resolve(window[globals[name]]);
      script.onerror = () => {
        delete libraries[name];
        script.remove();
        reject(Error('Could not load ' + name + '.'));
      };
      document.head.append(script);
    }));
  function enhance(root, options = {}) {
    const doc = root.ownerDocument,
      t = options.t || ((_es, en) => en),
      cleanups = [],
      timers = new Set(),
      urls = new Set();
    let alive = true;
    const scope = root.getRootNode();
    const ui = (tag, cls = '') => {
      const node = doc.createElement(tag);
      node.dataset.wikiUi = 'true';
      node.className = cls;
      return node;
    };
    const on = (node, type, handler, options) => {
      node.addEventListener(type, handler, options);
      cleanups.push(() => node.removeEventListener(type, handler, options));
    };
    const timer = (fn, delay) => {
      const id = setTimeout(() => {
        timers.delete(id);
        if (alive) fn();
      }, delay);
      timers.add(id);
      return id;
    };
    const status = ui('span', 'sr-only');
    status.setAttribute('role', 'status');
    root.append(status);
    const copyTimers = new WeakMap();
    const copyIcon = (node, icon) => {
      const glyph = doc.createElement('i');
      glyph.className = 'fa-solid fa-' + icon;
      glyph.setAttribute('aria-hidden', 'true');
      node.replaceChildren(glyph);
    };
    const copy = async (text, control, icon = 'copy') => {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else {
          const field = ui('textarea');
          field.value = text;
          root.append(field);
          field.select();
          const done = doc.execCommand('copy');
          field.remove();
          if (!done) throw Error();
        }
        if (options.copied) options.copied(Boolean(control?.classList.contains('wiki-section-link')));
        else status.textContent = t('Copiado', 'Copied');
        if (control && options.publicContent) {
          copyIcon(control, 'check');
          clearTimeout(copyTimers.get(control));
          copyTimers.set(control, timer(() => copyIcon(control, icon), 2000));
        }
      } catch {
        status.textContent = t('No se pudo copiar', 'Could not copy');
      }
    };
    const button = (label, fn) => {
      const node = ui('button', 'wiki-block-button');
      node.type = 'button';
      node.textContent = label;
      on(node, 'click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        fn(node);
      });
      return node;
    };
    const copyButtonFor = (label, source) => {
      const control = button(label, node => copy(source(), node));
      if (options.publicContent) {
        control.setAttribute('aria-label', label);
        control.classList.add('wiki-copy-icon');
        copyIcon(control, 'copy');
      }
      return control;
    };
    const remember = (key, value) => {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    };
    const recall = (key) => {
      try {
        return JSON.parse(localStorage.getItem(key));
      } catch {
        return null;
      }
    };
    TxWikiBlockSchema.assignBlockIds(root);
    const pageKey = 'txwiki:reader:' + location.origin + location.pathname;
    const definitions = [...root.querySelectorAll('.wiki-variables [data-variable]')].slice(0, 50),
      values = new Map(),
      substitutions = [];
    for (const definition of definitions) {
      const name = definition.dataset.variable;
      if (!/^[a-z][a-z0-9_]{0,39}$/i.test(name)) continue;
      const saved = recall(pageKey + ':variable:' + name);
      values.set(
        name,
        typeof saved === 'string' && saved.length <= 500 ? saved : definition.dataset.default || '',
      );
    }
    if (values.size) {
      const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode()))
        if (
          node.textContent.includes('{') &&
          !node.parentElement.closest('.wiki-variables,[data-math],[data-diagram],[data-wiki-ui]')
        ) {
          substitutions.push({ node, original: node.textContent });
          const code = node.parentElement.closest('pre');
          if (code) code.dataset.wikiVariable = 'true';
        }
      const update = () => {
        for (const item of substitutions)
          item.node.textContent = item.original.replace(/\\?\{([a-z][a-z0-9_]{0,39})\}/gi, (match, name) =>
            match.startsWith('\\') ? match.slice(1) : values.has(name) ? values.get(name) : match,
          );
      };
      update();
      for (const definition of definitions) {
        const name = definition.dataset.variable;
        if (!values.has(name)) continue;
        const label = ui('label', 'wiki-variable-control'),
          input = ui('input');
        input.type = 'text';
        input.maxLength = 500;
        input.value = values.get(name);
        label.append(doc.createTextNode(name + ' '), input);
        const description = definition.textContent;
        const hint = ui('span');
        hint.textContent = description;
        label.append(hint);
        definition.replaceChildren(label);
        on(input, 'input', () => {
          values.set(name, input.value);
          remember(pageKey + ':variable:' + name, input.value);
          update();
        });
      }
    }
    const text = (node) => {
      const clone = node.cloneNode(true);
      clone
        .querySelectorAll('[data-wiki-ui],[data-internal],.wiki-code-markers')
        .forEach((item) => item.remove());
      clone.querySelectorAll('[data-math],[data-diagram]').forEach((item) => {
        if (item.dataset.wikiSource !== undefined) item.textContent = item.dataset.wikiSource;
      });
      clone.querySelectorAll('.wiki-code-file[data-language="diff"] pre').forEach((item) => {
        item.textContent = item.textContent
          .split('\n')
          .map((line) => (/^[+-]/.test(line) ? line.slice(1) : line))
          .join('\n');
      });
      return clone.textContent || '';
    };
    const blockTypes = {
      '.wiki-steps': 'steps',
      '.wiki-faq': 'faq',
      '.wiki-tabs': 'tabs',
      '.wiki-columns': 'columns',
      '.wiki-changelog': 'changelog',
      '.wiki-file-tree': 'file-tree',
      '.wiki-api': 'api',
      '.wiki-copyable': 'copyable',
      'code.cmd': 'cmd',
      blockquote: 'quote',
      'details.wiki-spoiler': 'spoiler',
    };
    for (const fragment of root.querySelectorAll('code.cmd,.wiki-copyable'))
      on(fragment, 'click', (event) => {
        if (event.target.closest('button')) return;
        event.stopPropagation();
        if (!options.publicContent) copy(text(fragment));
      });
    for (const [selector, type] of Object.entries(blockTypes))
      root.querySelectorAll(selector).forEach((node) => {
        if (
          node.dataset.copy === 'no' ||
          (node.dataset.copy !== 'yes' &&
            !(
              window.TxWikiEditorSettings?.copyButton.blocks || [
                'steps',
                'faq',
                'tabs',
                'columns',
                'changelog',
                'file-tree',
                'api',
                'copyable',
                'cmd',
                'quote',
                'spoiler',
              ]
            ).includes(type))
        )
          return;
        const copyButton = copyButtonFor(t('Copiar', 'Copy'), () => text(node));
        copyButton.classList.add('wiki-copy-block');
        (node.tagName === 'DETAILS' && !options.publicContent ? node.querySelector('summary') || node : node).append(copyButton);
      });
    const groups = [...root.querySelectorAll('.wiki-tabs')],
      syncs = new Map();
    for (const group of groups) {
      const panels = [...group.children].filter((node) => node.classList.contains('wiki-tab'));
      if (!panels.length) continue;
      const nav = ui('div', 'wiki-tabs-nav');
      nav.setAttribute('role', 'tablist');
      nav.setAttribute('aria-label', t('Pestañas', 'Tabs'));
      group.prepend(nav);
      let active = 0;
      const key = group.dataset.sync;
      const choose = (index, broadcast = true) => {
        active = index;
        panels.forEach((panel, i) => {
          panel.hidden = i !== index;
          nav.children[i].setAttribute('aria-selected', String(i === index));
          nav.children[i].tabIndex = i === index ? 0 : -1;
        });
        if (key && broadcast) {
          const label = nav.children[index].textContent;
          remember('txwiki:tabs:' + key, label);
          for (const apply of syncs.get(key) || []) apply(label, false);
        }
      };
      panels.forEach((panel, i) => {
        const heading = panel.querySelector(':scope > h3'),
          label = heading?.textContent || String(i + 1),
          control = button(label, () => choose(i));
        control.setAttribute('role', 'tab');
        if (!panel.id) panel.id = uniqueId(doc, 'wiki-b-tab');
        panel.setAttribute('role', 'tabpanel');
        control.id = panel.id + '-control';
        control.setAttribute('aria-controls', panel.id);
        panel.setAttribute('aria-labelledby', control.id);
        if (heading) heading.hidden = true;
        on(control, 'keydown', (event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? panels.length - 1
                : (active + (event.key === 'ArrowRight' ? 1 : -1) + panels.length) % panels.length;
          choose(next);
          nav.children[next].focus();
        });
        nav.append(control);
        panel.wikiActivate = () => choose(i);
      });
      if (key) {
        if (!syncs.has(key)) syncs.set(key, []);
        syncs.get(key).push((label, broadcast) => {
          const index = [...nav.children].findIndex((node) => node.textContent === label);
          if (index >= 0) choose(index, broadcast);
        });
      }
      const saved = key ? recall('txwiki:tabs:' + key) : null,
        index =
          typeof saved === 'string' && saved.length <= 200
            ? [...nav.children].findIndex((node) => node.textContent === saved)
            : -1;
      choose(index >= 0 ? index : 0, false);
    }
    root.querySelectorAll('.wiki-faq[data-only-one="true"]').forEach((group) => {
      on(
        group,
        'toggle',
        (event) => {
          const item = event.target;
          if (item.tagName === 'DETAILS' && item.open && item.parentElement === group)
            for (const other of group.children)
              if (other !== item && other.tagName === 'DETAILS') other.open = false;
        },
        true,
      );
    });
    root.querySelectorAll('[data-glossary]').forEach((node, index) => {
      const tip = ui('span', 'wiki-glossary-tip');
      tip.id = uniqueId(doc, 'wiki-glossary-' + index);
      tip.setAttribute('role', 'tooltip');
      tip.textContent = node.dataset.glossary;
      tip.hidden = true;
      node.tabIndex = 0;
      node.setAttribute('aria-describedby', tip.id);
      node.append(tip);
      let pinned = false;
      const show = () => (tip.hidden = false),
        hide = () => { pinned = false; tip.hidden = true; };
      on(node, 'mouseenter', show);
      on(node, 'mouseleave', () => { if (!pinned) tip.hidden = true; });
      on(node, 'focus', show);
      on(node, 'blur', hide);
      on(node, 'click', () => { pinned = !pinned; tip.hidden = !pinned; });
      on(node, 'keydown', (event) => {
        if (event.key === 'Escape') hide();
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pinned = !pinned; tip.hidden = !pinned; }
      });
    });
    root.querySelectorAll('[data-spoiler]').forEach((node) => {
      const content = doc.createElement('span');
      while (node.firstChild) content.append(node.firstChild);
      content.hidden = true;
      node.hidden = false;
      const control = button(t('Mostrar spoiler', 'Reveal spoiler'), () => {
        content.hidden = !content.hidden;
        control.setAttribute('aria-expanded', String(!content.hidden));
      });
      control.setAttribute('aria-expanded', 'false');
      node.append(control, content);
    });
    root.querySelectorAll('[data-reader-tasks],.wiki-reader-tasks').forEach((list, index) => {
      const key = pageKey + ':tasks:' + (list.id || index),
        saved = recall(key),
        inputs = [...list.querySelectorAll('input[type="checkbox"]')];
      inputs.forEach((input, i) => {
        input.disabled = false;
        if (Array.isArray(saved) && typeof saved[i] === 'boolean') input.checked = saved[i];
        input.setAttribute('aria-label', input.parentElement.textContent.trim() || t('Tarea', 'Task'));
        on(input, 'change', () =>
          remember(
            key,
            inputs.map((item) => item.checked),
          ),
        );
      });
    });
    root.querySelectorAll('time[data-countdown]').forEach((node) => {
      const target = Date.parse(node.getAttribute('datetime'));
      if (!Number.isFinite(target)) return;
      const fallback = node.textContent;
      node.setAttribute('aria-live', 'off');
      let lastMinute = -1,
        scheduled = null;
      const display = doc.createTextNode(fallback);
      node.replaceChildren(display);
      const update = () => {
        if (!alive) return;
        if (doc.hidden) return;
        const seconds = Math.max(0, Math.ceil((target - Date.now()) / 1000)),
          days = Math.floor(seconds / 86400),
          hours = Math.floor((seconds % 86400) / 3600),
          minutes = Math.floor((seconds % 3600) / 60),
          value = [
            days + 'd',
            String(hours).padStart(2, '0') +
              ':' +
              String(minutes).padStart(2, '0') +
              ':' +
              String(seconds % 60).padStart(2, '0'),
          ].join(' ');
        display.nodeValue =
          (node.dataset.title ? node.dataset.title + ' · ' : '') +
          (seconds ? value : node.dataset.zero || fallback);
        const minute = Math.floor(seconds / 60);
        if (minute !== lastMinute) {
          node.setAttribute('aria-label', (node.dataset.title || '') + ' ' + value);
          lastMinute = minute;
        }
        if (seconds) scheduled = timer(update, 1000);
      };
      update();
      on(doc, 'visibilitychange', () => {
        if (scheduled) {
          clearTimeout(scheduled);
          timers.delete(scheduled);
          scheduled = null;
        }
        if (!doc.hidden) update();
      });
    });
    root.querySelectorAll('[data-math]').forEach((node) => {
      const original = node.cloneNode(true);
      original.querySelectorAll('[data-wiki-ui]').forEach(control => control.remove());
      original.querySelectorAll('br').forEach(line => line.replaceWith(doc.createTextNode('\n')));
      const source = original.textContent;
      node.dataset.wikiSource = source;
      node.setAttribute('aria-label', source);
      load('math', options.assetUrl)
        .then((runtime) => {
          if (!alive || !node.isConnected) return;
          try {
            const output = ui(node.dataset.math === 'block' ? 'div' : 'span', 'wiki-math-render');
            output.innerHTML = runtime.render(source, node.dataset.math === 'block');
            const anchor = node.querySelector(':scope > .wiki-section-link');
            node.replaceChildren(
              output,
              copyButtonFor(t('Copiar LaTeX', 'Copy LaTeX'), () => source),
              ...(anchor ? [anchor] : []),
            );
            const link = doc.createElement('link');
            link.rel = 'stylesheet';
            link.href =
              options.assetUrl ? options.assetUrl('/vendor/wiki/katex.min.css') : typeof localAssetUrl === 'function'
                ? localAssetUrl('/vendor/wiki/katex.min.css')
                : '/vendor/wiki/katex.min.css';
            if (!scope.querySelector('link[href="' + link.getAttribute('href') + '"]'))
              (scope instanceof ShadowRoot ? scope : doc.head).append(link);
          } catch (error) {
            node.textContent = error.message;
            node.setAttribute('role', 'alert');
          }
        })
        .catch(() => {
          node.textContent = source;
        });
    });
    const download = (body, name, type) => {
      const url = URL.createObjectURL(new Blob([body], { type }));
      urls.add(url);
      const link = doc.createElement('a');
      link.href = url;
      link.download = name;
      doc.body.append(link);
      link.click();
      link.remove();
      timer(() => {
        URL.revokeObjectURL(url);
        urls.delete(url);
      }, 1000);
    };
    root.querySelectorAll('[data-diagram]').forEach((node, index) => {
      const source = node.textContent;
      node.dataset.wikiSource = source;
      let stamp = 0;
      const render = async () => {
        const current = ++stamp;
        try {
          const runtime = await load('diagram', options.assetUrl),
            svg =
              node.dataset.diagram === 'plantuml'
                ? runtime.sanitizeSVG(
                    (await (options.request || api)('/api/diagram/plantuml', { method: 'POST', body: JSON.stringify({ source }) }))
                      .svg,
                    node.dataset.title,
                    node.dataset.description,
                  )
                : await runtime.render(source, {
                    dark: !doc.body.classList.contains('light'),
                    id: 'wikiDiagram' + index + 'x' + Date.now(),
                    title: node.dataset.title,
                    description: node.dataset.description,
                  });
          if (!alive || !node.isConnected || current !== stamp) return;
          const surface = ui('div', 'wiki-diagram-surface');
          surface.innerHTML = svg;
          let scale = 1,
            x = 0,
            y = 0,
            drag = null;
          const apply = () =>
            (surface.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')');
          const actions = ui('div', 'wiki-diagram-tools');
          actions.append(
            button('+', () => {
              scale = Math.min(4, scale + 0.25);
              apply();
            }),
            button('−', () => {
              scale = Math.max(0.25, scale - 0.25);
              apply();
            }),
            button(t('Restablecer', 'Reset'), () => {
              scale = 1;
              x = y = 0;
              apply();
            }),
            button('SVG', () => download(svg, 'diagram.svg', 'image/svg+xml')),
            button('PNG', () => {
              const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
              urls.add(url);
              const image = new Image();
              image.onload = () => {
                const canvas = doc.createElement('canvas');
                canvas.width = Math.min(4096, Math.max(1, image.naturalWidth || 1200));
                canvas.height = Math.min(4096, Math.max(1, image.naturalHeight || 800));
                try {
                  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
                  canvas.toBlob((blob) => {
                    if (blob && alive) download(blob, 'diagram.png', 'image/png');
                  }, 'image/png');
                } catch {
                  status.textContent = t('No se pudo descargar', 'Could not download');
                }
                URL.revokeObjectURL(url);
                urls.delete(url);
              };
              image.onerror = () => {
                URL.revokeObjectURL(url);
                urls.delete(url);
              };
              image.src = url;
            }),
          );
          on(surface, 'pointerdown', (event) => {
            drag = { x: event.clientX - x, y: event.clientY - y };
            surface.setPointerCapture(event.pointerId);
          });
          on(surface, 'pointermove', (event) => {
            if (!drag) return;
            x = event.clientX - drag.x;
            y = event.clientY - drag.y;
            apply();
          });
          on(surface, 'pointerup', () => (drag = null));
          const anchor = node.querySelector(':scope > .wiki-section-link');
          node.replaceChildren(actions, surface, ...(anchor ? [anchor] : []));
        } catch (error) {
          if (alive) {
            node.textContent = error.message;
            node.setAttribute('role', 'alert');
          }
        }
      };
      render();
      const observer = new MutationObserver(render);
      observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
      cleanups.push(() => observer.disconnect());
    });
    root.querySelectorAll('[data-page-id]').forEach((node) => {
      const id = node.dataset.pageId,
        controller = new AbortController();
      cleanups.push(() => controller.abort());
      fetch(
        (window.TxWikiEditorSettings?.endpoints.pageEmbed || '/api/page-embed/') +
          encodeURIComponent(id) +
          '?lang=' +
          encodeURIComponent(options.language || doc.documentElement.lang || 'en'),
        { signal: controller.signal, headers: { 'X-Wiki-Space': options.space || 'main' } },
      )
        .then((response) => {
          if (!response.ok) throw Error();
          return response.json();
        })
        .then(({ page }) => {
          if (!alive) return;
          const link = doc.createElement('a');
          link.href = options.pageHref?.(page) || '/' + encodeURIComponent(page.slug);
          const title = doc.createElement('strong'),
            excerpt = doc.createElement('p');
          title.textContent = page.title;
          excerpt.textContent = page.excerpt;
          link.append(title, excerpt);
          if (page.image) {
            const image = doc.createElement('img');
            image.src = page.image;
            image.alt = '';
            image.loading = 'lazy';
            link.prepend(image);
          }
          node.replaceChildren(link);
        })
        .catch(() => {
          if (alive) node.textContent = t('Página no disponible', 'Page unavailable');
        });
    });
    root.querySelectorAll('.wiki-iframe iframe').forEach((frame) => {
      const w = Number(frame.getAttribute('width')),
        h = Number(frame.getAttribute('height'));
      if (w > 0 && w <= 4096 && h > 0 && h <= 4096) frame.style.aspectRatio = w + '/' + h;
    });
    root.querySelectorAll('.wiki-gallery[data-gallery="carousel"]').forEach((gallery) => {
      gallery.setAttribute('role', 'region');
      gallery.setAttribute('aria-label', t('Carrusel de imágenes', 'Image carousel'));
      gallery.tabIndex = 0;
      on(gallery, 'keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        gallery.scrollBy({
          left: (event.key === 'ArrowRight' ? 1 : -1) * gallery.clientWidth,
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      });
    });
    root.querySelectorAll('.wiki-before-after').forEach((node) => {
      if (node.querySelectorAll('img').length !== 2) return;
      const range = ui('input', 'wiki-compare-slider');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.value = '50';
      range.setAttribute('aria-label', t('Comparar imágenes', 'Compare images'));
      range.setAttribute('aria-valuetext', '50%');
      const update = () => {
        node.style.setProperty('--wiki-compare', range.value + '%');
        range.setAttribute('aria-valuetext', range.value + '%');
      };
      on(range, 'input', update);
      node.append(range);
      update();
    });
    root.querySelectorAll('.wiki-hotspots').forEach((node) => {
      node.querySelectorAll('[data-hotspot-x]').forEach((point, index) => {
        const explanation = point.textContent;
        point.textContent = '';
        let pinned = false;
        const control = button(String(index + 1), () => { pinned = !pinned; tip.hidden = !pinned; control.setAttribute('aria-expanded',String(pinned)); }),
          tip = ui('span', 'wiki-hotspot-tip');
        tip.textContent = explanation;
        tip.hidden = true;
        tip.id = uniqueId(doc, 'wiki-point-' + index);
        control.setAttribute('aria-label', t('Punto', 'Point') + ' ' + (index + 1));
        control.setAttribute('aria-describedby', tip.id);
        control.setAttribute('aria-expanded', 'false');
        point.style.left = Math.max(0, Math.min(100, Number(point.dataset.hotspotX))) + '%';
        point.style.top = Math.max(0, Math.min(100, Number(point.dataset.hotspotY))) + '%';
        point.append(control, tip);
        on(control, 'focus', () => (tip.hidden = false));
        on(control, 'mouseenter', () => (tip.hidden = false));
        on(control, 'mouseleave', () => { if (!pinned) tip.hidden = true; });
        on(control, 'blur', () => { pinned = false; tip.hidden = true; control.setAttribute('aria-expanded','false'); });
        on(control, 'keydown', (event) => {
          if (event.key === 'Escape') { pinned = false; tip.hidden = true; control.setAttribute('aria-expanded','false'); }
        });
      });
    });
    // Native dialog provides focus containment, Escape and a useful fallback.
    const images = [...root.querySelectorAll('img')].filter(
      (image) => !image.closest('.wiki-page-embed,.wiki-before-after,.wiki-hotspots'),
    );
    let lightbox = null;
    const closeLightbox = () => {
      if (lightbox) {
        lightbox.close();
        lightbox.remove();
        lightbox = null;
      }
    };
    images.forEach((image, index) => {
      image.tabIndex = 0;
      image.setAttribute('role', 'button');
      image.setAttribute('aria-label', t('Ampliar imagen', 'Enlarge image') + ': ' + (image.alt || ''));
      const open = () => {
        closeLightbox();
        const dialog = ui('dialog', 'wiki-lightbox'),
          large = doc.createElement('img'),
          caption = doc.createElement('p');
        let current = index,
          start = 0;
        const choose = (value) => {
          current = (value + images.length) % images.length;
          large.src = images[current].src;
          large.alt = images[current].alt;
          caption.textContent =
            images[current].closest('figure')?.querySelector('figcaption')?.textContent || large.alt;
        };
        dialog.setAttribute('aria-label', t('Visor de imágenes', 'Image viewer'));
        dialog.append(
          button(t('Cerrar', 'Close'), closeLightbox),
          button('←', () => choose(current - 1)),
          large,
          button('→', () => choose(current + 1)),
          caption,
        );
        on(dialog, 'keydown', (event) => {
          if (event.key === 'ArrowLeft') choose(current - 1);
          if (event.key === 'ArrowRight') choose(current + 1);
        });
        on(dialog, 'cancel', (event) => {
          event.preventDefault();
          closeLightbox();
          image.focus();
        });
        on(dialog, 'pointerdown', (event) => (start = event.clientX));
        on(dialog, 'pointerup', (event) => {
          if (Math.abs(event.clientX - start) > 60) choose(current + (event.clientX < start ? 1 : -1));
        });
        doc.body.append(dialog);
        lightbox = dialog;
        choose(index);
        dialog.showModal();
        dialog.querySelector('button').focus();
      };
      on(image, 'click', open);
      on(image, 'keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });
    });
    cleanups.push(closeLightbox);
    for (const node of root.querySelectorAll(TxWikiBlockSchema.blockSelector)) {
      const control = button('#', (trigger) => {
        const url = new URL(options.pageUrl || location.href);
        url.searchParams.delete('tab');
        url.searchParams.delete('new');
        url.hash = node.id;
        copy(url.href, trigger);
      });
      control.classList.add('wiki-section-link');
      control.textContent = '';
      control.setAttribute('aria-label', t('Copiar enlace del bloque', 'Copy block link'));
      if (options.publicContent) copyIcon(control, 'copy');
      if (node.tagName === 'IMG') node.after(control);
      else if (node.tagName === 'DETAILS') (options.publicContent ? node : node.querySelector('summary') || node).append(control);
      else node.append(control);
    }
    const reveal = () => {
      let id;
      try {
        id = decodeURIComponent(location.hash.slice(1));
      } catch {
        return;
      }
      if (!id) return;
      const target = [...root.querySelectorAll('[id]')].find((node) => node.id === id);
      if (!target) return;
      for (let node = target; node && node !== root; node = node.parentElement) {
        if (node.tagName === 'DETAILS') node.open = true;
        node.wikiActivate?.();
      }
      target.classList.add('wiki-anchor-active');
      timer(() => target.classList.remove('wiki-anchor-active'), 1800);
    };
    on(window, 'hashchange', reveal);
    reveal();
    return () => {
      alive = false;
      for (const cleanup of cleanups) cleanup();
      for (const id of timers) clearTimeout(id);
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }
  window.TxWikiExtraBlocks = { enhance };
})();
