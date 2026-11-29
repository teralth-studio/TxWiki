import katex from 'katex';
import DOMPurify from 'dompurify';
export function render(source, displayMode = false) {
  if (typeof source !== 'string' || source.length > 10000 || /\\(?:href|url|includegraphics|html\w*|gdef|global)\b/i.test(source)) throw new Error('This formula contains an unsupported command or is too large.');
  const html = katex.renderToString(source, { displayMode, throwOnError: true, trust: false, strict: 'error', maxExpand: 500, maxSize: 20, output: 'htmlAndMathml', macros: Object.create(null) });
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true, mathMl: true, svg: true }, FORBID_TAGS: ['a', 'img', 'foreignObject', 'script'], FORBID_ATTR: ['href', 'xlink:href'] });
}
