const fs = require('node:fs');
const { publicFile } = require('./project-layout');

const assetPattern = /^\/wiki-assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:js|css|woff2?|ttf|svg|png|webp)$/;
const stable = new Set(['/wiki-brand.svg', '/wiki-theme.js']);

function isWikiAsset(url) {
  return stable.has(url) || url.startsWith('/wiki-assets/');
}

function serveWikiAsset(req, res, next, url, sendAsset) {
  if (!stable.has(url) && !assetPattern.test(url)) return res.sendStatus(404);
  const target = publicFile('wiki-build/' + url.slice(1));
  if (sendAsset && /\.(?:js|css)$/.test(url)) {
    return fs.promises.readFile(target).then(body => {
      res.set('Cache-Control', stable.has(url) ? 'no-cache' : 'public, max-age=31536000, immutable');
      return sendAsset(req, res.type(url.endsWith('.css') ? 'css' : 'js'), body);
    }).catch(error => error.code === 'ENOENT' ? res.sendStatus(404) : next(error));
  }
  return res.sendFile(target, {
    dotfiles: 'deny',
    headers: { 'Cache-Control': stable.has(url) ? 'no-cache' : 'public, max-age=31536000, immutable' },
  }, error => {
    if (!error) return;
    if (error.status === 404 && !res.headersSent) return res.sendStatus(404);
    return next(error);
  });
}

function wikiDocument(code) {
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  if (!code) return html;
  if (!/^(?:[45]\d{2}|maintenance)$/.test(String(code))) throw new Error('Invalid public error code');
  return html.replace('<html ', '<html data-wiki-error="' + code + '" ');
}

module.exports = { isWikiAsset, serveWikiAsset, wikiDocument };
