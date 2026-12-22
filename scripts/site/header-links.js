'use strict';

const HEADER_LINK_LIMIT = 5;
const { cleanContent, prepareContent } = require('../editor-content');

function normalizeHeaderLink(input, languages, { internalNotes = false, previousContent } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Object.assign(new Error('El enlace no es válido.'), { status: 400 });
  const { titles } = input;
  const isPage = input.type === 'page';
  const url = isPage ? '/navigation' : input.url;
  const external = isPage ? false : input.external;
  if (typeof url !== 'string' || !url.trim() || url.trim().length > 2048)
    throw Object.assign(new Error('Escribe una URL válida de hasta 2048 caracteres.'), { status: 400 });
  if (typeof external !== 'boolean')
    throw Object.assign(new Error('Indica si el enlace es externo o interno.'), { status: 400 });
  const normalizedUrl = url.trim();
  if (external) {
    let parsed;
    try {
      parsed = new URL(normalizedUrl);
    } catch {
      throw Object.assign(new Error('La URL externa debe comenzar con https:// o http://.'), { status: 400 });
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password)
      throw Object.assign(new Error('La URL externa debe ser HTTP o HTTPS y no puede incluir credenciales.'), {
        status: 400,
      });
  } else if (
    !normalizedUrl.startsWith('/') ||
    normalizedUrl.startsWith('//') ||
    normalizedUrl.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(normalizedUrl)
  ) {
    throw Object.assign(new Error('La URL interna debe ser una ruta local que comience con /.'), { status: 400 });
  }
  if (!titles || typeof titles !== 'object' || Array.isArray(titles))
    throw Object.assign(new Error('Añade un título en al menos un idioma activo.'), { status: 400 });
  const activeLanguages = new Set(languages);
  const normalizedTitles = {};
  for (const [language, title] of Object.entries(titles)) {
    if (!activeLanguages.has(language) || typeof title !== 'string' || title.trim().length > 80)
      throw Object.assign(new Error('Revisa los títulos de los idiomas activos (máximo 80 caracteres).'), {
        status: 400,
      });
    if (title.trim()) normalizedTitles[language] = title.trim();
  }
  if (!Object.keys(normalizedTitles).length)
    throw Object.assign(new Error('Añade un título en al menos un idioma activo.'), { status: 400 });
  const icon = input.icon;
  if (icon && icon !== 'none' && (typeof icon !== 'string' || icon.length > 80 || !/^(?:(?:fa-solid|fa-regular|fa-brands)\s+)?fa-[a-z0-9-]+$/.test(icon)))
    throw Object.assign(new Error('Invalid header link icon.'), { status: 400 });
  const link = { url: normalizedUrl, external, titles: normalizedTitles, ...(icon && icon !== 'none' ? { icon } : {}) };
  if (!isPage) return link;
  if (!input.content || typeof input.content !== 'object' || Array.isArray(input.content) ||
      Object.entries(input.content).some(([code, html]) => !activeLanguages.has(code) || typeof html !== 'string') ||
      Buffer.byteLength(JSON.stringify(input.content)) > 1024 * 1024)
    throw Object.assign(new Error('Invalid navigation page content.'), { status: 400 });
  return {
    ...link,
    type: 'page',
    content: previousContent === undefined
      ? Object.fromEntries(Object.entries(input.content).map(([code, html]) => [code, cleanContent(html, { internalNotes })]))
      : prepareContent(previousContent, input.content, internalNotes),
  };
}

function normalizeHeaderLinks(value, languages, { metadataOnly = false, internalNotes = false, contentId } = {}) {
  if (!Array.isArray(value) || value.length > HEADER_LINK_LIMIT)
    throw Object.assign(new Error('No se pueden crear más de 5 enlaces.'), { status: 400 });
  const ids = new Set();
  return value.map((link) => {
    if (!link || typeof link.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(link.id) || ids.has(link.id))
      throw Object.assign(new Error('Uno de los enlaces guardados no es válido.'), { status: 400 });
    ids.add(link.id);
    const activeFields = fields => Object.fromEntries(Object.entries(fields || {}).filter(([code]) => languages.includes(code)));
    const titles = activeFields(link.titles);
    const normalized = normalizeHeaderLink({
      ...link,
      titles: Object.keys(titles).length ? titles : { en: Object.values(link.titles || {})[0] || 'Navigation' },
      ...(link.type === 'page' ? { content: metadataOnly || (contentId !== undefined && contentId !== link.id) ? {} : activeFields(link.content) } : {}),
    }, languages, { internalNotes });
    if (normalized.type === 'page') normalized.url = '/navigation/' + link.id;
    return { id: link.id, ...normalized };
  });
}

module.exports = { HEADER_LINK_LIMIT, normalizeHeaderLink, normalizeHeaderLinks };
