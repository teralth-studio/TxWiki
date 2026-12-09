(() => {
  'use strict';
  const cleanups = new WeakMap();
  const settings = Object.freeze({ collapseByDefault: true, collapseThreshold: 25, wrapByDefault: false });
  let generatedId = 0;
  const uniqueId = (doc, prefix) => {
    let id;
    do id = prefix + '-' + ++generatedId;
    while (doc.getElementById(id));
    return id;
  };
  const safeLanguage = value => {
    if (!value || value.length > 24) return false;
    for (let index = 0; index < value.length; index++) {
      const code = value.charCodeAt(index);
      if (!(code >= 97 && code <= 122) && !(code >= 48 && code <= 57) && code !== 95 && code !== 45) return false;
    }
    return true;
  };
  function enhance(root, options = {}) {
    if (!root) return () => {};
    cleanups.get(root)?.();
    const doc = root.ownerDocument,
      view = doc.defaultView,
      schema = window.TxWikiBlockSchema;
    const t = options.t || ((_es, en) => en),
      config = { ...settings, ...options.codeBlock };
    const disposers = [],
      timers = new Set(),
      urls = new Set(),
      tabActivators = new Map();
    let alive = true;
    const later = (callback, delay) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (alive) callback();
      }, delay);
      timers.add(timer);
      return timer;
    };
    const ui = (tag, className = '') => {
      const node = doc.createElement(tag);
      node.className = className;
      node.dataset.wikiUi = 'true';
      return node;
    };
    const status = ui('span', 'sr-only');
    status.setAttribute('role', 'status');
    root.append(status);
    const copyTimers = new WeakMap();
    const copy = async (text, button, heading = false) => {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else {
          const field = ui('textarea');
          field.value = text;
          root.append(field);
          field.select();
          if (!doc.execCommand('copy')) throw Error('Copy failed');
          field.remove();
        }
        if (options.copied) options.copied(heading);
        else status.textContent = t('Copiado', 'Copied');
        if (options.publicContent && button.querySelector('i')) {
          const icon = button.querySelector('i');
          clearTimeout(copyTimers.get(button)?.timer);
          icon.className = 'fa-solid fa-check';
          const timer = later(() => { icon.className = heading ? 'fa-solid fa-hashtag' : 'fa-solid fa-copy'; }, 2000);
          copyTimers.set(button, { timer });
          return;
        }
        if (button) {
          const pending = copyTimers.get(button);
          clearTimeout(pending?.timer);
          const label = pending?.label ?? button.textContent;
          button.textContent = t('¡Copiado!', 'Copied!');
          const timer = later(() => { button.textContent = label; copyTimers.delete(button); }, 2000);
          copyTimers.set(button, { timer, label });
        }
      } catch {
        status.textContent = t('No se pudo copiar', 'Could not copy');
      }
    };
    const button = (label, action) => {
      const node = ui('button', 'wiki-block-button');
      node.type = 'button';
      node.textContent = label;
      node.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        action(node);
      });
      return node;
    };
    function activateFiles(group) {
      const files = [...group.querySelectorAll(':scope > .wiki-code-file')];
      if (!files.length) return;
      const nav = ui('div', 'wiki-code-tabs');
      nav.setAttribute('role', 'tablist');
      nav.setAttribute('aria-label', t('Archivos de código', 'Code files'));
      group.prepend(nav);
      const choose = (index) => {
        files.forEach((file, i) => {
          file.hidden = i !== index;
          nav.children[i]?.setAttribute('aria-selected', String(i === index));
          if (nav.children[i]) nav.children[i].tabIndex = i === index ? 0 : -1;
        });
      };
      files.forEach((file, index) => {
        const raw = file.querySelector('pre')?.textContent || '',
          language = safeLanguage(file.dataset.language || '') ? file.dataset.language : 'text';
        const filename = schema.filename(file.dataset.filename, language),
          name = button(filename, () => choose(index));
        name.setAttribute('role', 'tab');
        const panelId = schema.valid('id', file.id)
          ? file.id
          : uniqueId(doc, 'wiki-code-panel');
        file.id = panelId;
        name.setAttribute('aria-controls', panelId);
        file.setAttribute('role', 'tabpanel');
        name.addEventListener('keydown', (event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? files.length - 1
                : (index + (event.key === 'ArrowRight' ? 1 : -1) + files.length) % files.length;
          choose(next);
          nav.children[next].focus();
        });
        nav.append(name);
        tabActivators.set(file, () => choose(index));
        const pre = file.querySelector('pre');
        if (!pre) return;
        const label = file.querySelector(':scope > .wiki-code-label');
        if (label) label.hidden = true;
        const header = ui('div', 'wiki-code-heading'),
          title = ui('span');
        title.textContent = filename + ' · ' + language.toUpperCase();
        header.append(title);
        const actions = ui('div', 'wiki-code-actions');
        const text = () => schema.codeText(pre.textContent || '', language);
        actions.append(
          button(t('Copiar', 'Copy'), (node) => copy(text(), node)),
          button(t('Descargar', 'Download'), () => {
            const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain;charset=utf-8' }));
            urls.add(url);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.append(link);
            link.click();
            link.remove();
            later(() => {
              URL.revokeObjectURL(url);
              urls.delete(url);
            }, 1000);
          }),
        );
        const wrap = file.dataset.wrap === 'true' || (file.dataset.wrap !== 'false' && config.wrapByDefault);
        file.classList.toggle('wiki-code-wrap', wrap);
        const wrapButton = button(t('Ajustar líneas', 'Wrap lines'), (node) => {
          const active = file.classList.toggle('wiki-code-wrap');
          node.setAttribute('aria-pressed', String(active));
        });
        wrapButton.setAttribute('aria-pressed', String(wrap));
        actions.append(wrapButton);
        const lines = raw.split('\n'),
          threshold = Math.max(1, Math.min(200, Number(config.collapseThreshold) || 25));
        if (lines.length > threshold) {
          const collapsed =
            file.dataset.collapsed === 'true' ||
            (file.dataset.collapsed !== 'false' && config.collapseByDefault);
          file.classList.toggle('wiki-code-collapsed', collapsed);
          file.style.setProperty('--wiki-code-limit', threshold * 1.6 + 'em');
          const toggle = button(
            collapsed ? t('Mostrar más', 'Show more') : t('Mostrar menos', 'Show less'),
            (node) => {
              const active = file.classList.toggle('wiki-code-collapsed');
              node.textContent = active ? t('Mostrar más', 'Show more') : t('Mostrar menos', 'Show less');
              node.setAttribute('aria-expanded', String(!active));
            },
          );
          toggle.setAttribute('aria-expanded', String(!collapsed));
          actions.append(toggle);
        }
        const anchor = file.querySelector(':scope > .wiki-section-link');
        if (anchor) actions.append(anchor);
        header.append(actions);
        pre.before(header);
        const surface = doc.createElement('div');
        surface.className = 'wiki-code-surface';
        pre.before(surface);
        surface.append(pre);
        const marks = ui('div', 'wiki-code-markers');
        marks.setAttribute('aria-hidden', 'true');
        const highlights = schema.highlightedLines(file.dataset.highlight || '', lines.length);
        lines.forEach((line, index) => {
          const mark = ui('span', 'wiki-code-marker');
          if (highlights.has(index + 1)) mark.classList.add('is-highlighted');
          if (language === 'diff' && (line.startsWith('+') || line.startsWith('-')))
            mark.classList.add(line[0] === '+' ? 'is-added' : 'is-removed');
          if (file.dataset.lineNumbers === 'true') mark.textContent = String(index + 1);
          marks.append(mark);
        });
        surface.prepend(marks);
        file.classList.toggle('wiki-code-numbered', file.dataset.lineNumbers === 'true');
        if (options.highlight)
          Promise.resolve(options.highlight())
            .then((prism) => {
              if (!alive || !pre.isConnected || raw.length > 200000 || pre.dataset.wikiVariable) return;
              const code = pre.querySelector('code') || pre,
                grammar = prism?.languages?.[language === 'html' ? 'markup' : language];
              if (grammar) code.innerHTML = prism.highlight(raw, grammar, language);
            })
            .catch(() => {});
      });
      choose(0);
    }
    disposers.push(window.TxWikiExtraBlocks?.enhance(root, options) || (() => {}));
    root.querySelectorAll('.wiki-code-group').forEach(activateFiles);
    root.querySelectorAll('[data-callout="custom"]').forEach((node) => {
      const color = node.dataset.color;
      if (!schema.valid('data-color', color)) return;
      const original = [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16));
      const apply = () => {
        const light = doc.body.classList.contains('light');
        let rgb = [...original];
        const luminance = (values) =>
          values
            .map((value) => {
              const channel = value / 255;
              return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            })
            .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
        for (let count = 0; count < 25; count++) {
          const lum = luminance(rgb),
            contrast = light ? 1.05 / (lum + 0.05) : (lum + 0.05) / 0.05;
          if (contrast >= 5.5) break;
          rgb = rgb.map((value) => Math.round(light ? value * 0.85 : value + (255 - value) * 0.15));
        }
        node.style.setProperty(
          '--wiki-callout-color',
          '#' + rgb.map((value) => value.toString(16).padStart(2, '0')).join(''),
        );
      };
      apply();
      const observer = new MutationObserver(apply);
      observer.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
      disposers.push(() => observer.disconnect());
    });
    root.querySelectorAll('details[data-open]').forEach((node) => {
      node.open = node.dataset.open === 'true';
    });
    root.querySelectorAll('.wiki-api').forEach((node) => {
      const header = node.querySelector(':scope > summary');
      if (!header) return;
      const method = node.dataset.method || 'GET',
        path = node.dataset.path || '/';
      node.setAttribute('aria-label', method + ' endpoint ' + path);
      const target = (node.dataset.baseUrl || '') + path;
      const copyUrl = button(t('Copiar URL', 'Copy URL'), control => copy(target, control));
      if (options.publicContent) {
        copyUrl.setAttribute('aria-label', copyUrl.textContent);
        copyUrl.classList.add('wiki-copy-icon');
        copyUrl.textContent = '';
        const icon = doc.createElement('i');
        icon.className = 'fa-solid fa-copy';
        icon.setAttribute('aria-hidden', 'true');
        copyUrl.append(icon);
      }
      (options.publicContent ? node : header).append(copyUrl);
    });
    const headings = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')];
    schema.assignHeadingIds(headings);
    for (const heading of headings) {
      for (const alias of (heading.dataset.anchorAliases || '')
        .split(' ')
        .filter((value) => schema.valid('id', value))) {
        if (root.querySelector('[id="' + CSS.escape(alias) + '"]')) continue;
        const anchor = ui('span', 'wiki-anchor-alias');
        anchor.id = alias;
        heading.prepend(anchor);
      }
      const control = button('#', () => {
        const url = new URL(options.pageUrl || location.href);
        url.searchParams.delete('tab');
        url.searchParams.delete('new');
        url.hash = heading.id;
        copy(url.href, control, true);
      });
      control.classList.add('wiki-section-link');
      control.textContent = '';
      if (options.publicContent) {
        const icon = doc.createElement('i');
        icon.className = 'fa-solid fa-hashtag';
        icon.setAttribute('aria-hidden', 'true');
        control.append(icon);
      }
      control.setAttribute('aria-label', t('Copiar enlace de sección', 'Copy section link'));
      heading.append(control);
    }
    function revealHash() {
      let id;
      try {
        id = decodeURIComponent(view.location.hash.slice(1));
      } catch {
        return;
      }
      if (!schema.valid('id', id)) return;
      const target = [...root.querySelectorAll('[id]')].find((node) => node.id === id);
      if (!target) return;
      let node = target.parentElement;
      while (node && node !== root) {
        if (node.tagName === 'DETAILS') node.open = true;
        tabActivators.get(node)?.();
        node = node.parentElement;
      }
      target.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      });
    }
    view.addEventListener('hashchange', revealHash);
    disposers.push(() => view.removeEventListener('hashchange', revealHash));
    if (view.location.hash) revealHash();
    const cleanup = () => {
      alive = false;
      for (const dispose of disposers) dispose();
      for (const timer of timers) clearTimeout(timer);
      for (const url of urls) URL.revokeObjectURL(url);
    };
    cleanups.set(root, cleanup);
    return cleanup;
  }
  window.TxWikiBlocks = { enhance, dispose: (root) => cleanups.get(root)?.(), codeDefaults: settings };
})();
