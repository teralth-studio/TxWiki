'use strict';
const MarkdownIt = require('markdown-it'),
  { parseDocument } = require('htmlparser2'),
  { Element, Text } = require('domhandler');
const { getOuterHTML, textContent, appendChild, removeElement, replaceElement } = require('domutils');
const { cleanContent } = require('./editor-content');
const parser = new MarkdownIt({ html: true, linkify: false, maxNesting: 32 });
const fence = parser.renderer.rules.fence;
parser.renderer.rules.fence = (tokens, index, options, env, self) => {
  const token = tokens[index];
  if (token.info.trim() === 'mermaid')
    return (
      '<pre data-diagram="mermaid" data-title="Diagram" data-description="Imported Mermaid diagram">' +
      parser.utils.escapeHtml(token.content) +
      '</pre>'
    );
  return fence(tokens, index, options, env, self);
};
function importRichMarkdown(markdown) {
  if (typeof markdown !== 'string' || !markdown.trim() || markdown.includes('\0'))
    throw Object.assign(Error('Choose valid, non-empty Markdown.'), { status: 400 });
  if (Buffer.byteLength(markdown) > 1024 * 1024)
    throw Object.assign(Error('The Markdown file must be no larger than 1 MB.'), { status: 413 });
  const document = parseDocument(parser.render(markdown));
  const walk = (node, protectedContent = false) => {
    const protectedNode =
      protectedContent ||
      ['pre', 'code', 'script', 'style', 'textarea'].includes(node.name) ||
      node.attribs?.['data-internal'] !== undefined;
    if (node.name === 'p' && !protectedNode && /^\$\$[\s\S]+\$\$$/.test(textContent(node).trim())) {
      const value = textContent(node).trim().slice(2, -2).trim();
      node.name = 'div';
      node.attribs = { 'data-math': 'block' };
      node.children = [];
      appendChild(node, new Text(value));
      return;
    }
    if (node.name === 'blockquote') {
      const p = node.children.find((child) => child.name === 'p'),
        first = p?.children[0];
      const match =
        first?.type === 'text' && first.data.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/);
      if (match) {
        node.name = 'div';
        node.attribs = {
          class: 'hint wiki-callout',
          'data-callout': {
            NOTE: 'info',
            TIP: 'success',
            IMPORTANT: 'info',
            WARNING: 'warning',
            CAUTION: 'error',
          }[match[1]],
        };
        first.data = first.data.slice(match[0].length);
      }
    }
    if (node.name === 'li') {
      const first = node.children[0],
        text = first?.name === 'p' ? first.children[0] : first,
        match = text?.type === 'text' && text.data.match(/^\[([ xX])\]\s+/);
      if (match) {
        text.data = text.data.slice(match[0].length);
        const input = new Element('input', {
          type: 'checkbox',
          disabled: '',
          ...(match[1].toLowerCase() === 'x' ? { checked: '' } : {}),
        });
        const parent = text.parent,
          index = parent.children.indexOf(text);
        parent.children.splice(index, 0, input);
        input.parent = parent;
      }
    }
    if (node.type === 'text' && !protectedNode && node.data.includes('$')) {
      const pattern = /(?<!\\)\$([^$\n]+)\$/g;
      let match,
        last = 0;
      const replacements = [];
      while ((match = pattern.exec(node.data))) {
        if (match.index > last) replacements.push(new Text(node.data.slice(last, match.index)));
        const formula = new Element('span', { 'data-math': 'inline' });
        appendChild(formula, new Text(match[1]));
        replacements.push(formula);
        last = pattern.lastIndex;
      }
      if (replacements.length) {
        if (last < node.data.length) replacements.push(new Text(node.data.slice(last)));
        const parent = node.parent,
          index = parent.children.indexOf(node);
        parent.children.splice(index, 1, ...replacements);
        for (const child of replacements) child.parent = parent;
        return;
      }
    }
    for (const child of [...(node.children || [])]) walk(child, protectedNode);
  };
  walk(document);
  const html = cleanContent(getOuterHTML(document));
  if (Buffer.byteLength(html) > 2 * 1024 * 1024)
    throw Object.assign(Error('The converted document is too large.'), { status: 413 });
  return {
    html,
    warnings: [],
    title: textContent(document.children.find((child) => child.name === 'h1') || { children: [] })
      .trim()
      .slice(0, 150),
  };
}
function exportMarkdown(html) {
  const document = parseDocument(cleanContent(html));
  const warnings = new Set();
  const escape = (value) => String(value).replace(/([\\`*_[\]{}])/g, '\\$1');
  const walk = (node) => {
    if (node.type === 'text') return escape(node.data);
    if (node.type === 'root') return node.children.map(walk).join('');
    if (node.attribs?.['data-wiki-ui'] !== undefined || node.attribs?.['data-internal'] !== undefined)
      return '';
    const raw = textContent(node),
      body = () => node.children.map(walk).join('');
    if (node.attribs?.['data-math'])
      return node.attribs['data-math'] === 'inline' ? '$' + raw + '$' : '\n\n$$\n' + raw + '\n$$\n\n';
    if (node.attribs?.['data-diagram'])
      return '\n\n```' + node.attribs['data-diagram'] + '\n' + raw + '\n```\n\n';
    if (node.name === 'time' && node.attribs?.['data-countdown']) return raw;
    if (/^h[1-6]$/.test(node.name)) return '\n\n' + '#'.repeat(Number(node.name[1])) + ' ' + body() + '\n\n';
    if (node.name === 'p' && !node.attribs.class) return '\n\n' + body() + '\n\n';
    if (node.name === 'br') return '  \n';
    if (node.name === 'hr') return '\n\n---\n\n';
    if (['strong', 'b'].includes(node.name)) return '**' + body() + '**';
    if (['em', 'i'].includes(node.name)) return '*' + body() + '*';
    if (['s', 'del'].includes(node.name)) return '~~' + body() + '~~';
    if (node.name === 'a')
      return (
        '[' +
        body() +
        '](' +
        String(node.attribs.href || '').replace(/[()\s]/g, (char) => encodeURIComponent(char)) +
        ')'
      );
    if (node.name === 'img')
      return (
        '![' +
        escape(node.attribs.alt || '') +
        '](' +
        String(node.attribs.src || '').replace(/[()\s]/g, (char) => encodeURIComponent(char)) +
        ')'
      );
    if (node.name === 'code' && node.parent?.name !== 'pre') {
      const runs = raw.match(/`+/g) || [];
      const marker = '`'.repeat(Math.max(1, ...runs.map((run) => run.length + 1)));
      return marker + raw + marker;
    }
    if (node.name === 'pre') {
      const language =
        (
          node.attribs.class ||
          node.children.find((child) => child.name === 'code')?.attribs?.class ||
          ''
        ).match(/language-([a-z0-9_-]+)/i)?.[1] || '';
      const marker = '`'.repeat(Math.max(3, ...(raw.match(/`+/g) || []).map((run) => run.length + 1)));
      return '\n\n' + marker + language + '\n' + raw + '\n' + marker + '\n\n';
    }
    if (node.name === 'blockquote')
      return (
        '\n\n' +
        body()
          .trim()
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n') +
        '\n\n'
      );
    if (node.name === 'input') return node.attribs.checked !== undefined ? '[x] ' : '[ ] ';
    if (node.name === 'li') return '- ' + body().trim() + '\n';
    if (['ul', 'ol'].includes(node.name)) return '\n\n' + body() + '\n';
    if (
      ['section', 'details', 'table', 'figure', 'aside', 'iframe', 'span', 'div', 'kbd'].includes(node.name)
    ) {
      warnings.add('Some blocks are exported as semantic HTML to preserve their content.');
      return '\n\n' + getOuterHTML(node) + '\n\n';
    }
    return body();
  };
  return { markdown: walk(document).trim() + '\n', warnings: [...warnings] };
}
module.exports = { importRichMarkdown, exportMarkdown };
