const fs = require('node:fs');
const path = require('node:path');
const { publicFile } = require('./project-layout');

const assetPattern = /^\/wiki-assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:js|css|woff2?|ttf|svg|png|webp)$/;
const adminMedia = /^\/admin-media\/[A-Za-z0-9_.-]+\.(?:png|svg|webp|jpg)$/;
const stable = new Set(['/wiki-brand.svg', '/wiki-theme.js']);

function isWikiAsset(url) {
  return stable.has(url) || url.startsWith('/wiki-assets/') || url.startsWith('/admin-media/');
}

function serveWikiAsset(req, res, next, url, sendAsset) {
  if (!stable.has(url) && !assetPattern.test(url) && !adminMedia.test(url)) return res.sendStatus(404);
  const assetName = path.posix.basename(url);
  const target = publicFile(stable.has(url)
    ? path.join('wiki-build', assetName)
    : path.join('wiki-build', adminMedia.test(url) ? 'admin-media' : 'wiki-assets', assetName));
  if (sendAsset && /\.(?:js|css)$/.test(url)) {
    // codeql[js/path-injection] The filename is reduced to one path segment after the strict URL allowlist above.
    return fs.promises.readFile(target).then(body => {
      res.set('Cache-Control', stable.has(url) ? 'no-cache' : 'public, max-age=31536000, immutable');
      return sendAsset(req, res.type(url.endsWith('.css') ? 'css' : 'js'), body);
    }).catch(error => error.code === 'ENOENT' ? res.sendStatus(404) : next(error));
  }
  // codeql[js/path-injection] Only a basename matching the fixed asset allowlist reaches this file response.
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
