'use strict';

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { brotliCompress, gzip, constants } = require('node:zlib');
const encode = {
  br: input => promisify(brotliCompress)(input, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
  gzip: promisify(gzip),
};
const prepared = new Map();

async function sendAsset(req, res, input) {
  const id = createHash('sha256').update(input).digest('base64url');
  const preferred = req.acceptsEncodings('br', 'gzip', 'identity');
  res.vary('Accept-Encoding');
  if (!preferred) return res.sendStatus(406);
  res.set('ETag', 'W/"' + id + '"');
  if (req.fresh) return res.status(304).end();
  if (preferred === 'identity') return res.send(input);
  const key = preferred + ':' + id;
  let cached = prepared.get(key);
  if (!cached) {
    if (prepared.size >= 48) prepared.delete(prepared.keys().next().value);
    cached = encode[preferred](input).catch(error => { prepared.delete(key); throw error; });
    prepared.set(key, cached);
  }
  return res.set('Content-Encoding', preferred).send(await cached);
}
const { publicFile } = require('./project-layout');
const { isWikiAsset, serveWikiAsset, wikiDocument } = require('./public-frontend');

const documents = new Map([
  ['/installer.html', 'installer.html'],
  ['/already_installed.html', 'already_installed.html'],
]);
const noCache = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

function sendPublicHtml(file, transformHtml) {
  if (file !== 'index.html' && ![...documents.values()].includes(file))
    throw new Error('Unknown document');
  return async (req, res, next) => {
    try {
      const isAdminPath = req.path === '/admin' || req.path.startsWith('/admin/');
      const target = file === 'index.html' && isAdminPath ? 'admin.html' : file;
      let html = target === 'index.html'
        ? wikiDocument()
        : await fs.promises.readFile(publicFile(target), 'utf8');
      if (transformHtml) {
        const result = await transformHtml(html, req);
        if (typeof result === 'string') html = result;
        else if (result && typeof result.html === 'string') {
          html = result.html;
          if (Number.isInteger(result.status)) res.status(result.status);
        }
      }
      return res.set(noCache).type('html').send(html);
    } catch (error) {
      return next(error);
    }
  };
}

function sendStandaloneUpdaterHtml() {
  return sendPublicHtml('index.html', html => html);
}

function decodePath(req, res) {
  try { return decodeURIComponent(req.path); }
  catch { res.sendStatus(400); return null; }
}

function publicScripts(req, res, next) {
  if (!['GET', 'HEAD'].includes(req.method)) return next();
  const pathname = decodePath(req, res);
  if (pathname === null) return;
  if (isWikiAsset(pathname)) return serveWikiAsset(req, res, next, pathname, sendAsset);
  if (pathname === '/installer.js')
    return res.set(noCache).sendFile(publicFile('installer.js'), { dotfiles: 'deny' });
  if (/\.(?:js|mjs|cjs|map)$/i.test(pathname) && !pathname.startsWith('/api/'))
    return res.sendStatus(404);
  return next();
}

function publicStaticOnly(req, res, next) {
  if (!['GET', 'HEAD'].includes(req.method)) return next();
  const pathname = decodePath(req, res);
  if (pathname === null) return;
  if (pathname === '/assets/favicon.svg' || pathname === '/favicon.svg')
    return serveWikiAsset(req, res, next, '/wiki-brand.svg');
  const installerFont = pathname.match(/^\/installer\/fonts\/(ibm-plex-(?:sans|mono)-latin-(?:400|500|600)-normal\.woff2)$/);
  if (installerFont)
    return res.set('Cache-Control', 'public, max-age=86400').sendFile(publicFile('installer/fonts/' + installerFont[1]));
  const document = documents.get(pathname);
  if (document) return sendPublicHtml(document)(req, res, next);
  if (pathname === '/admin.html') return res.redirect(303, '/admin');
  if (pathname === '/installer.css')
    return res.set(noCache).sendFile(publicFile('installer.css'), { dotfiles: 'deny' });
  if (/\.(?:css|woff2?|ttf|png|svg|webp)$/i.test(pathname) && !pathname.startsWith('/media/') && !pathname.startsWith('/uploads/') && !pathname.startsWith('/theme-assets/'))
    return res.sendStatus(404);
  return next();
}

async function preparePublicAssets({ installer = false } = {}) {
  const files = installer ? ['installer.html', 'already_installed.html', 'installer.js', 'installer.css'] : ['index.html', 'admin.html'];
  await Promise.all(files.map(file => fs.promises.access(publicFile(file), fs.constants.R_OK)));
}

module.exports = { publicScripts, publicStaticOnly, sendPublicHtml, sendStandaloneUpdaterHtml, preparePublicAssets };
