'use strict';
const https = require('node:https');
const path = require('node:path').posix;
const { parseDocument } = require('htmlparser2');
const { findAll, findOne, getInnerHTML, removeElement } = require('domutils');
const { fromBufferPromise } = require('yauzl');
const { targetUrl, resolvePublic } = require('./editor-link-checker');
const { cleanContent } = require('./editor-content');
const { importRichMarkdown } = require('./editor-markdown');

const limit = 1024 * 1024;
const assetPrefix = '/uploads/txwiki-import-resource/';
const supportedPage = /\.(?:html?|md)$/i;
const images = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'], ['.webp', 'image/webp']]);
const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
let activeWebsiteImports = 0;

function allowedWebsiteOrigins(value = process.env.EDITOR_IMPORT_ORIGINS) {
  const origins = new Set();
  for (const entry of String(value || '').split(',')) {
    try {
      const url = new URL(entry.trim());
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
          url.pathname === '/' && !url.search && !url.hash) origins.add(url.origin);
    } catch {}
  }
  return origins;
}

function getWebsitePage(url, address) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 4500);
    const done = (error, result) => {
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve(result);
    };
    const request = https.get(url, {
      signal: controller.signal,
      agent: false,
      headers: { Accept: 'text/html', 'Accept-Encoding': 'identity', 'User-Agent': 'TxWiki-Import/1' },
      lookup: (_host, options, callback) => {
        if (options.all) callback(null, [address]);
        else callback(null, address.address, address.family);
      },
    }, async response => {
      try {
        const status = response.statusCode;
        const redirect = [301, 302, 303, 307, 308].includes(status) && response.headers.location;
        if (redirect) {
          response.destroy();
          return done(null, { redirect });
        }
        if (status !== 200 || !String(response.headers['content-type'] || '').toLowerCase().startsWith('text/html') ||
            ![undefined, 'identity'].includes(response.headers['content-encoding']) ||
            Number(response.headers['content-length']) > limit)
          throw invalid('The website did not return a supported HTML page.', 422);
        done(null, { html: (await readBounded(response, limit)).toString('utf8') });
      } catch (error) {
        response.destroy();
        done(error);
      }
    });
    request.on('error', done);
  });
}

async function readBounded(stream, max) {
  const buffers = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > max) throw invalid('The import exceeds the size limit.', 413);
    buffers.push(chunk);
  }
  return Buffer.concat(buffers, size);
}

function parsePage(html, rewrite) {
  const document = parseDocument(html);
  const title = findOne(node => node.name === 'title', document.children);
  const start = findOne(node => node.name === 'main', document.children) ||
    findOne(node => node.name === 'article', document.children) ||
    findOne(node => node.name === 'body', document.children) || document;
  for (const node of findAll(item => ['script', 'style', 'noscript', 'nav', 'form', 'iframe', 'template'].includes(item.name), start.children))
    removeElement(node);
  for (const node of findAll(item => Boolean(item.attribs?.href || item.attribs?.src), start.children)) {
    for (const key of ['href', 'src']) {
      if (!node.attribs[key]) continue;
      const value = rewrite(node.attribs[key], key);
      if (value) node.attribs[key] = value;
      else delete node.attribs[key];
    }
  }
  return { title: title?.children.find(node => node.type === 'text')?.data?.trim().slice(0, 150) || '',
    html: cleanContent(getInnerHTML(start)) };
}

async function importWebsite(value, permittedOrigins = allowedWebsiteOrigins()) {
  if (typeof value !== 'string' || value.length > 2048) throw invalid('Enter a valid HTTPS address.');
  let url;
  try { url = targetUrl(value); } catch { throw invalid('Enter a valid HTTPS address.'); }
  const origin = url.origin;
  if (url.protocol !== 'https:' || !permittedOrigins.has(origin))
    throw invalid('This website has not been authorized for import.', 403);
  if (activeWebsiteImports >= 4) throw invalid('Try again after the current imports finish.', 429);
  activeWebsiteImports++;
  try {
    for (let hop = 0; hop < 3; hop++) {
      const address = await resolvePublic(url);
      const page = await getWebsitePage(url, address);
      if (!page.redirect) {
        return parsePage(page.html, value => {
          if (value.startsWith('#')) return value;
          try {
            const target = new URL(value, url);
            return ['https:', 'http:', 'mailto:'].includes(target.protocol) && !target.username && !target.password
              ? target.href : '';
          } catch { return ''; }
        });
      }
      url = targetUrl(new URL(page.redirect, url).href);
      if (url.origin !== origin) throw invalid('The website redirected outside the authorized origin.', 422);
    }
    throw invalid('The website redirected too many times.', 422);
  } catch (error) {
    if (error.status) throw error;
    throw invalid('The website could not be imported.', 422);
  } finally {
    activeWebsiteImports--;
  }
}

function archivePath(value) {
  if (value.length > 240 || value.includes('\\') || /[:\u0000-\u001f\u007f]/.test(value)) return '';
  if (value.split('/').some(part => !part || part === '.' || part === '..')) return '';
  return value;
}

async function importArchive(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 2800000 || encoded.length % 4 ||
      /[^A-Za-z0-9+/=]/.test(encoded)) throw invalid('Choose a ZIP archive up to 2 MB.');
  let archive;
  try {
    const data = Buffer.from(encoded, 'base64');
    if (!data.length || data.length > 2 * limit) throw invalid('Choose a ZIP archive up to 2 MB.');
    archive = await fromBufferPromise(data, { validateEntrySizes: true, strictFileNames: true });
    if (archive.entryCount > 100) throw invalid('The ZIP contains too many entries.', 413);
    const documents = new Map();
    const files = new Map();
    const seen = new Set();
    let total = 0;
    for await (const entry of archive.eachEntry()) {
      const directory = entry.fileName.endsWith('/');
      const name = archivePath(directory ? entry.fileName.slice(0, -1) : entry.fileName);
      const kind = (entry.externalFileAttributes >>> 28) & 0xf;
      if (!name || entry.isEncrypted() || kind === 10 || seen.has(entry.fileName))
        throw invalid('The ZIP contains unsupported entries.');
      seen.add(entry.fileName);
      if (directory) continue;
      total += entry.uncompressedSize;
      if (total > 3 * limit || entry.uncompressedSize > limit)
        throw invalid('The ZIP expands beyond the import limit.', 413);
      const mime = images.get(path.extname(name).toLowerCase());
      const markup = supportedPage.test(name);
      if (!mime && !markup) continue;
      const content = await readBounded(await archive.openReadStreamPromise(entry), limit);
      if (markup) documents.set(name, content.toString('utf8'));
      else if (mime) files.set(name, { name: path.basename(name), mime, bytes: content.toString('base64') });
    }
    if (!documents.size) throw invalid('The ZIP contains no Markdown or HTML pages.');
    const ids = new Map([...documents.keys()].sort().map((name, index) => [name, 'wiki-b-import-' + (index + 1)]));
    const referenced = new Set();
    const pages = [...ids].map(([name, id]) => {
      const source = documents.get(name);
      const html = /\.md$/i.test(name) ? importRichMarkdown(source).html : source;
      const resources = new Set();
      const converted = parsePage(html, (value, attr) => {
        const scheme = value.slice(0, 8).toLowerCase();
        if (scheme === 'https://' || scheme.startsWith('http://') || value.slice(0, 7).toLowerCase() === 'mailto:' || value.startsWith('#')) return value;
        if (value.startsWith('/') || value.includes('\\')) return '';
        let relative;
        try { relative = decodeURIComponent(value.split(/[?#]/, 1)[0]); } catch { return ''; }
        const resolved = archivePath(path.normalize(path.join(path.dirname(name), relative)));
        if (attr === 'href' && ids.has(resolved)) return '#' + ids.get(resolved);
        if (attr === 'src' && files.has(resolved)) {
          resources.add(resolved);
          referenced.add(resolved);
          return assetPrefix + encodeURIComponent(resolved);
        }
        return '';
      });
      return { id, path: name, title: converted.title || path.basename(name, path.extname(name)), html: converted.html,
        resources: [...resources] };
    });
    return { pages, files: Object.fromEntries([...referenced].map(name => [name, files.get(name)])) };
  } catch (error) {
    if (error.status) throw error;
    throw invalid('The ZIP could not be opened.');
  } finally {
    if (archive?.isOpen) archive.close();
  }
}

module.exports = { allowedWebsiteOrigins, importWebsite, importArchive };
