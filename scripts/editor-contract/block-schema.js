  'use strict';
  const attributes = Object.freeze({
    'aria-hidden': /^(true|false)$/,
    id: /^wiki-[hb]-[\p{L}\p{N}-]{1,160}$/u,
    'data-anchor-aliases': /^wiki-[hb]-[\p{L}\p{N}-]{1,160}(?: wiki-[hb]-[\p{L}\p{N}-]{1,160}){0,7}$/u,
    'data-heading-anchor': /^true$/,
    'data-tx-block': /^\[[\s\S]{1,64998}\]$/,
    'data-tx-id': /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|legacy-\d{1,10})$/,
    'data-tx-slot': /^(?:body|[0-9]{1,2}|(?:h|[0-9]{1,2}):[0-9])$/,
    'data-internal': /^true$/,
    'data-math': /^(inline|block)$/,
    'data-diagram': /^(mermaid|plantuml)$/,
    'data-title': /^[^<>\x00-\x1f]{1,200}$/,
    'data-description': /^[^<>\x00-\x1f]{0,1000}$/,
    'data-countdown': /^true$/,
    'data-timezone': /^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+){0,2}$/,
    'data-zero': /^[^<>\x00-\x1f]{0,200}$/,
    'data-badge': /^(neutral|success|info|warning|error)$/,
    'data-page-id': /^[1-9]\d{0,19}$/,
    'data-embed-space': /^[A-Za-z0-9-]{1,100}$/,
    'data-drawing': /^[\s\S]{1,18000}$/,
    'data-wiki-search': /^true$/,
    'data-inline-button': /^(primary|secondary)$/,
    'data-sync': /^[a-z0-9_-]{1,64}$/i,
    'data-only-one': /^(true|false)$/,
    'data-copy': /^(auto|yes|no)$/,
    'data-spoiler': /^true$/,
    'data-glossary': /^[^<>\x00-\x1f]{1,1000}$/,
    'data-reader-tasks': /^true$/,
    'data-hotspot-x': /^(?:100|\d{1,2})(?:\.\d{1,2})?$/,
    'data-hotspot-y': /^(?:100|\d{1,2})(?:\.\d{1,2})?$/,
    'data-variable': /^[a-z][a-z0-9_]{0,39}$/i,
    'data-expression': /^[a-z][a-z0-9_]{0,39}$/i,
    'data-default': /^[^<>\x00-\x1f]{0,500}$/,
    'data-version': /^true$/,
    'data-gallery': /^(grid|carousel)$/,
    'data-tree-source': /^[\s\S]{0,30000}$/,
    'data-color': /^#[a-f0-9]{6}$/i,
    'data-icon':
      /^fa-(?:circle-info|circle-check|triangle-exclamation|circle-xmark|bell|lightbulb|flag|star|book|shield|circle-question)$/,
    'data-callout': /^(?:success|info|warning|error|custom)$/,
    'data-open': /^(?:true|false)$/,
    'data-columns': /^[234]$/,
    'data-language': /^[a-z0-9_-]{1,24}$/i,
    'data-filename': /^[\p{L}\p{N} _.-]{1,120}$/u,
    'data-collapsed': /^(?:true|false|auto)$/,
    'data-wrap': /^(?:true|false|auto)$/,
    'data-line-numbers': /^(?:true|false)$/,
    'data-highlight': /^(?:[1-9]\d{0,4}(?:-[1-9]\d{0,4})?)(?:,[1-9]\d{0,4}(?:-[1-9]\d{0,4})?){0,49}$|^$/,
    'data-method': /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/,
    'data-path': /^\/[\p{L}\p{N} _./{}?=&%:,+@~-]{0,499}$/u,
    'data-base-url': /^https:\/\/[a-z0-9.-]+(?::443)?(?:\/[a-z0-9._~%/-]*)?$/i,
    'data-status': /^[1-5]\d{2}$/,
  });
  function valid(name, value) {
    return Object.hasOwn(attributes, name) && attributes[name].test(String(value));
  }
  function safeHref(value) {
    const raw = String(value || '').trim();
    if (!raw || /^\/\//.test(raw) || /[\\\x00-\x1f]/.test(raw)) return false;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      if (!/^https?:\/\//i.test(raw) && !/^mailto:/i.test(raw)) return false;
      try {
        const url = new URL(raw);
        return !url.username && !url.password;
      } catch {
        return false;
      }
    }
    return true;
  }
  function filterAttributes(attrs) {
    return Object.fromEntries(
      Object.entries(attrs).filter(([name, value]) => !Object.hasOwn(attributes, name) || valid(name, value)),
    );
  }
  function slug(text) {
    return (
      String(text)
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 130) || 'section'
    );
  }
  function assignHeadingIds(headings) {
    const counts = new Map(),
      used = new Set();
    const labels = headings.map((heading) => {
      const clone = heading.cloneNode(true);
      clone.querySelectorAll('[data-wiki-ui],[data-internal]').forEach((node) => node.remove());
      return clone.textContent || '';
    });
    for (const heading of headings)
      if (valid('id', heading.id)) counts.set(heading.id, (counts.get(heading.id) || 0) + 1);
    headings.forEach((heading, index) => {
      const base = 'wiki-h-' + slug(labels[index]);
      const current = heading.id;
      if (
        valid('id', current) &&
        (heading.dataset.headingAnchor === 'true' || current === base ||
          (current.startsWith(base + '-') && /^\d+$/.test(current.slice(base.length + 1)))) &&
        !used.has(current)
      ) {
        used.add(current);
        return;
      }
      delete heading.dataset.headingAnchor;
      let id = base,
        suffix = 2;
      while (used.has(id) || counts.has(id)) id = base + '-' + suffix++;
      if (valid('id', current) && current !== id) {
        const aliases = [
          ...new Set([
            ...(heading.dataset.anchorAliases || '').split(' ').filter((value) => valid('id', value)),
            current,
          ]),
        ].slice(-8);
        heading.dataset.anchorAliases = aliases.join(' ');
      }
      heading.id = id;
      used.add(id);
    });
    return headings;
  }
  function filename(value, language = 'text') {
    const extension =
      {
        javascript: 'js',
        typescript: 'ts',
        python: 'py',
        bash: 'sh',
        csharp: 'cs',
        cpp: 'cpp',
        text: 'txt',
        markdown: 'md',
      }[language] ||
      language.replace(/[^a-z0-9]/g, '') ||
      'txt';
    return (
      String(value || 'code.' + extension)
        .split(/[\\/]/)
        .pop()
        .replace(/[^\p{L}\p{N} _.-]/gu, '_')
        .replace(/^\.+/, '')
        .slice(0, 120) || 'code.' + extension
    );
  }
  const blockSelector =
    '.wiki-spoiler,.wiki-steps,.wiki-step,.wiki-changelog,.wiki-changelog-entry,.wiki-faq,.wiki-faq-item,.wiki-tabs,.wiki-tab,.wiki-columns,.wiki-gallery,.wiki-file-tree,.wiki-variables,[data-countdown],code.cmd,.wiki-copyable,[data-glossary],.wiki-api,.wiki-code-file,figure,img,[data-diagram],[data-math],.external-link-card,.wiki-page-embed';
  function assignBlockIds(root) {
    const used = new Set([...root.querySelectorAll('h1[id],h2[id],h3[id],h4[id]')].map((node) => node.id));
    let index = 0;
    for (const node of root.querySelectorAll(blockSelector)) {
      if (valid('id', node.id) && !used.has(node.id)) {
        used.add(node.id);
        continue;
      }
      const clone = node.cloneNode(true);
      clone.querySelectorAll('[data-internal],[data-wiki-ui]').forEach((child) => child.remove());
      const title =
        node.dataset.title ||
        clone.querySelector('summary,h3,figcaption,strong')?.textContent ||
        node.getAttribute('alt') ||
        node.dataset.filename ||
        node.classList[0] ||
        'block';
      const base = 'wiki-b-' + slug(title);
      let id = base;
      while (used.has(id)) id = base + '-' + ++index;
      node.id = id;
      used.add(id);
    }
    return root;
  }
  function codeText(text, language) {
    return language === 'diff'
      ? String(text)
          .split('\n')
          .map((line) => (/^[+-]/.test(line) ? line.slice(1) : line))
          .join('\n')
      : String(text);
  }
  function highlightedLines(value, count) {
    const lines = new Set();
    if (!valid('data-highlight', value)) return lines;
    for (const group of String(value).split(',').filter(Boolean)) {
      const [start, last = start] = group.split('-').map(Number);
      for (let line = start; line <= Math.min(last, count, start + 10000); line++) lines.add(line);
    }
    return lines;
  }
  module.exports = {
    attributes,
    valid,
    safeHref,
    filterAttributes,
    slug,
    assignHeadingIds,
    assignBlockIds,
    blockSelector,
    filename,
    codeText,
    highlightedLines,
  };
