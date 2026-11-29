'use strict';

const MarkdownIt = require('markdown-it');
const MAX_MARKDOWN_BYTES = 1024 * 1024;
const parser = new MarkdownIt({ html: false, linkify: false, typographer: false, maxNesting: 32 });

class MarkdownImportError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function importMarkdown(markdown, clean) {
  if (typeof markdown !== 'string' || !markdown.trim() || markdown.includes('\0'))
    throw new MarkdownImportError('Choose a valid, non-empty Markdown file.');
  if (Buffer.byteLength(markdown, 'utf8') > MAX_MARKDOWN_BYTES)
    throw new MarkdownImportError('The Markdown file must be no larger than 1 MB.', 413);
  const tokens = parser.parse(markdown.replace(/^\uFEFF/, ''), {});
  const heading = tokens.findIndex(token => token.type === 'heading_open' && token.tag === 'h1');
  const title = heading < 0 ? '' : (tokens[heading + 1]?.children || [])
    .filter(token => ['text', 'code_inline', 'image', 'softbreak'].includes(token.type))
    .map(token => token.type === 'softbreak' ? ' ' : token.content).join('').trim().slice(0, 150);
  // Use the same sanitizer as normal page saves; never fetch referenced resources.
  const html = clean(parser.renderer.render(tokens, parser.options, {}));
  if (Buffer.byteLength(html, 'utf8') > 2 * MAX_MARKDOWN_BYTES)
    throw new MarkdownImportError('The converted document is too large. Split it into smaller files.', 413);
  return { html, title };
}

module.exports = { importMarkdown, MarkdownImportError, MAX_MARKDOWN_BYTES };
