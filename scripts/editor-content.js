'use strict';
const sanitizeHtml = require('sanitize-html');
const { parseDocument } = require('htmlparser2');
const { getOuterHTML, removeElement, appendChild, prepend, textContent } = require('domutils');
const basePolicy = require('./page-html-policy');
const settings = require('./editor-contract/frame-policy');
const blockSchema = require('./editor-contract/block-schema');
function hasInternalNotes(value) {
  const stack = [parseDocument(String(value || ''))];
  while (stack.length) {
    const node = stack.pop();
    if (node.attribs && Object.hasOwn(node.attribs, 'data-internal')) return true;
    const encoded = node.attribs?.['data-tx-block'];
    if (encoded && encoded.length <= 65000) {
      try { const value = JSON.parse(encoded); if (typeof value?.[0] === 'string' && value[0].startsWith('Nota interna')) return true; } catch {}
    }
    for (const child of node.children || []) stack.push(child);
  }
  return false;
}
function validFrameUrl(value, config = settings.iframe) {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      url.hostname.endsWith('.')
    )
      return null;
    if (config.mode !== 'any' && !config.allowedDomains.includes(url.hostname.toLowerCase())) return null;
    if (!/^\/[a-z0-9_./?=&%{}~+@,;:-]*$/i.test(url.pathname + url.search)) return null;
    return url.href;
  } catch {
    return null;
  }
}
function frameOrigins(config = settings.iframe) {
  return config.mode === 'any' ? ['https:'] : config.allowedDomains.map((host) => 'https://' + host);
}
function policyFor({ internalNotes = false, iframe = settings.iframe } = {}) {
  const transformTags = { ...basePolicy.transformTags };
  // Private markers survive tag-specific normalisation on authorised writes.
  for (const [tag, transform] of Object.entries(transformTags))
    transformTags[tag] = (name, attrs) => {
      const result = transform(name, attrs);
      if (Object.hasOwn(attrs, 'data-internal')) result.attribs['data-internal'] = 'true';
      return result;
    };
  return {
    ...basePolicy,
    allowedIframeHostnames: iframe.mode === 'any' ? undefined : iframe.allowedDomains,
    exclusiveFilter: (frame) => Object.hasOwn(frame.attribs, 'data-internal') && !internalNotes,
    transformTags: {
      ...transformTags,
      iframe: (tagName, attrs) => {
        const src = validFrameUrl(attrs.src, iframe);
        return {
          tagName,
          attribs: {
            ...(src ? { src } : {}),
            ...(Object.hasOwn(attrs, 'data-internal') ? { 'data-internal': 'true' } : {}),
            title: String(attrs.title || 'Embedded content').slice(0, 200),
            loading: 'lazy',
            sandbox: 'allow-scripts allow-same-origin allow-presentation',
            referrerpolicy: 'no-referrer',
            allow: 'fullscreen; picture-in-picture',
            allowfullscreen: '',
            ...Object.fromEntries(
              ['width', 'height']
                .filter(
                  (key) =>
                    /^\d{1,4}$/.test(attrs[key] || '') &&
                    Number(attrs[key]) > 0 &&
                    Number(attrs[key]) <= 4096,
                )
                .map((key) => [key, attrs[key]]),
            ),
          },
        };
      },
      '*': (tagName, attrs) => {
        const attribs = blockSchema.filterAttributes(attrs);
        if (Object.hasOwn(attrs, 'data-internal')) attribs['data-internal'] = 'true';
        return { tagName, attribs };
      },
    },
  };
}
function cleanContent(value, options = {}) {
  const text = String(value || '');
  if (Buffer.byteLength(text, 'utf8') > 2 * 1024 * 1024)
    throw Object.assign(Error('The document must be no larger than 2 MB.'), { status: 413 });
  // Remove entire private subtrees before any tag-specific transform can drop
  // their marker (for example a table cell or an unrecognised wrapper).
  const document = parseDocument(text);
  const stack = [{ node: document, depth: 0 }],
    sources = [];
  let nodes = 0,
    diagrams = 0,
    math = 0,
    images = 0,
    countdowns = 0;
  while (stack.length) {
    const { node, depth } = stack.pop();
    if (++nodes > 50000 || depth > 50)
      throw Object.assign(Error('The document has too many elements or nesting levels.'), { status: 413 });
    for (const child of [...(node.children || [])]) {
      const encodedBlock = child.attribs?.['data-tx-block'];
      if (encodedBlock) {
        let value;
        try { if (encodedBlock.length <= 65000) value = JSON.parse(encodedBlock); } catch {}
        if (child.name !== 'div' || !Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string' ||
          value[0].length > 100 || !value[1] || typeof value[1] !== 'object' || Array.isArray(value[1]) ||
          Object.entries(value[1]).length > 18 || Object.entries(value[1]).some(([name, field]) => name.length > 80 || typeof field !== 'string' || field.length > 30000)) delete child.attribs['data-tx-block'];
        else if (value[0].startsWith('Nota interna')) child.attribs['data-internal'] = 'true';
      }
      if (child.attribs && Object.hasOwn(child.attribs, 'data-internal')) {
        if (!options.internalNotes) {
          removeElement(child);
          continue;
        }
        child.attribs['data-internal'] = 'true';
        if (!basePolicy.allowedTags.includes(child.name)) child.name = 'aside';
      }
      if (child.attribs?.['data-diagram'] || child.attribs?.['data-math']) sources.push(child);
      if (
        (child.attribs?.['data-countdown'] && ++countdowns > 50) ||
        (child.attribs?.['data-diagram'] && ++diagrams > 20) ||
        (child.attribs?.['data-math'] && ++math > 200) ||
        (child.name === 'img' && ++images > 200)
      )
        throw Object.assign(
          Error('The document contains too many interactive blocks, diagrams, formulas or images.'),
          { status: 413 },
        );
      stack.push({ node: child, depth: depth + 1 });
    }
  }
  for (const node of sources)
    if (textContent(node).length > (node.attribs['data-diagram'] ? 20000 : 10000))
      throw Object.assign(Error('A diagram or formula exceeds the source limit.'), { status: 413 });
  const output = sanitizeHtml(getOuterHTML(document), policyFor(options));
  if (Buffer.byteLength(output, 'utf8') > 2 * 1024 * 1024)
    throw Object.assign(Error('The cleaned document must be no larger than 2 MB.'), { status: 413 });
  return output;
}
function mergeProtectedNotes(previous, next) {
  const before = parseDocument(String(previous || '')),
    after = parseDocument(String(next || ''));
  const notes = [];
  const visit = (node, anchor = null) => {
    if (node.attribs && Object.hasOwn(node.attribs, 'data-internal')) {
      let sibling = node.next;
      while (sibling && !blockSchema.valid('id', sibling.attribs?.id || '')) sibling = sibling.next;
      notes.push({ html: getOuterHTML(node), parent: anchor, next: sibling?.attribs?.id || null });
      return;
    }
    const current = blockSchema.valid('id', node.attribs?.id || '') ? node.attribs.id : anchor;
    for (const child of node.children || []) visit(child, current);
  };
  visit(before);
  const anchors = new Map();
  const collect = (node) => {
    if (node.attribs?.id) anchors.set(node.attribs.id, node);
    for (const child of node.children || []) collect(child);
  };
  collect(after);
  for (const note of notes) {
    const nodes = [...parseDocument(note.html).children],
      target = note.next ? anchors.get(note.next) : null,
      parent = target?.parent || (note.parent ? anchors.get(note.parent) : null) || after;
    for (const node of nodes) {
      removeElement(node);
      if (target) prepend(target, node);
      else appendChild(parent, node);
    }
  }
  return cleanContent(getOuterHTML(after), { internalNotes: true });
}
function contentMap(value, options = {}) {
  let data = typeof value === 'string' ? JSON.parse(value) : value;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  return Object.fromEntries(
    Object.entries(data)
      .filter(([, html]) => typeof html === 'string')
      .map(([lang, html]) => [lang, cleanContent(html, options)]),
  );
}
function publicText(html) {
  const document = parseDocument(cleanContent(html));
  const stack = [document];
  while (stack.length) {
    const node = stack.pop();
    for (const child of [...(node.children || [])])
      if (child.attribs?.['data-spoiler'] !== undefined) removeElement(child);
      else stack.push(child);
  }
  return textContent(document).replace(/\s+/g, ' ').trim();
}
function prepareContent(previous, incoming, allowNotes) {
  if (!allowNotes && Object.values(incoming).some(hasInternalNotes))
    throw Object.assign(Error('Your role cannot create or edit internal notes.'), { status: 403 });
  const old = contentMap(previous, { internalNotes: true }),
    next = contentMap(incoming, { internalNotes: allowNotes });
  if (!allowNotes)
    for (const lang of new Set([...Object.keys(old), ...Object.keys(next)]))
      if (hasInternalNotes(old[lang])) next[lang] = mergeProtectedNotes(old[lang], next[lang] || '');
  return next;
}
function assertFrameChanges(previous, incoming, allowed) {
  if (allowed) return;
  const frames = (value) => {
    const found = [];
    for (const html of Object.values(contentMap(value))) {
      const walk = (node) => {
        if (node.name === 'iframe') found.push(getOuterHTML(node));
        const block = node.attribs?.['data-tx-block'];
        if (block) {
          const [name, fields] = JSON.parse(block);
          if (fields.URL && fields['Restringir incrustación'] !== 'true' && (
            name === 'YouTube' || validFrameUrl(fields.URL)
          )) found.push(JSON.stringify([name, fields.URL]));
        }
        for (const child of node.children || []) walk(child);
      };
      walk(parseDocument(html));
    }
    return found.sort();
  };
  if (JSON.stringify(frames(previous)) !== JSON.stringify(frames(incoming)))
    throw Object.assign(Error('Your role cannot change iframe embeds.'), { status: 403 });
}
function capabilities(user, config = settings) {
  const role = user?.role || '';
  return {
    sourceCode: Boolean(user) && config.sourceCode.allowedRoles.includes(role),
    internalNotes: Boolean(user) && config.internalNotes.allowedRoles.includes(role),
    iframe: Boolean(user) && config.iframe.allowedRoles.includes(role),
    advancedIframe: Boolean(user) && config.iframe.advancedRoles.includes(role),
  };
}
function sanitizationReport(source, clean) {
  const counts = { executable: 0, handlers: 0, urls: 0, attributes: 0 },
    stack = [parseDocument(source)];
  while (stack.length) {
    const node = stack.pop();
    if (['script', 'style', 'object', 'embed', 'svg'].includes(node.name)) counts.executable++;
    for (const [name, value] of Object.entries(node.attribs || {})) {
      if (/^on/i.test(name)) counts.handlers++;
      else if (
        ((name === 'src' || name === 'href') && !blockSchema.safeHref(value)) ||
        (node.name === 'iframe' && name === 'src' && !validFrameUrl(value))
      )
        counts.urls++;
      else if (
        !(basePolicy.allowedAttributes[node.name] || []).includes(name) &&
        !basePolicy.allowedAttributes['*'].includes(name)
      )
        counts.attributes++;
    }
    for (const child of node.children || []) stack.push(child);
  }
  const labels = {
    executable: 'Executable or unsupported embedded tags removed',
    handlers: 'Inline event handlers removed',
    urls: 'Unsafe or unsupported URLs removed',
    attributes: 'Unsupported attributes removed',
  };
  const warnings = Object.entries(counts)
    .filter(([, count]) => count)
    .map(([key, count]) => labels[key] + ': ' + count + '.');
  if (source !== clean && !warnings.length)
    warnings.push('HTML structure, styles or metadata were normalised.');
  return { removed: counts, warnings };
}
module.exports = {
  settings,
  capabilities,
  hasInternalNotes,
  cleanContent,
  policyFor,
  validFrameUrl,
  frameOrigins,
  mergeProtectedNotes,
  contentMap,
  prepareContent,
  assertFrameChanges,
  publicText,
  sanitizationReport,
};
