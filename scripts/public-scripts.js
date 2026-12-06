const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { obfuscate } = require('js-confuser');
const { minify } = require('html-minifier-terser');
const lightningcss = require('lightningcss');
const { prismBundle } = require('./prism-bundle');
const { publicFile } = require('./project-layout');

const publicRoot = path.join(__dirname, '..', 'custom', 'templates', 'default', 'public');
const scripts = new Map([
  ['/legacy-app.js', 'legacy-app.js'],
  ['/legacy-shell.js', 'legacy-shell.js'],
  ['/account-auth.js', 'account-auth.js'],
  ['/public/shared/frontend.js', path.join('public','shared','frontend.js')],
  ['/public/view/wiki.js', path.join('public','view','wiki.js')],
  ['/error-screen.js', 'error-screen.js'],
  ['/public/user_settings/profile-ui.js', path.join('public', 'user_settings', 'profile-ui.js')],
  ['/public/profile/public-profile.js', path.join('public', 'profile', 'public-profile.js')],
  ['/oauth-complete.js', 'oauth-complete.js'],
  ['/theme-bootstrap.js', 'theme-bootstrap.js'],
  ['/notifications.js', 'notifications.js'],
  ['/file-upload.js', 'file-upload.js'],
  ['/pagination.js', 'pagination.js'],
  ['/app.js', 'app.js'],
  ['/dialog.js', 'dialog.js'],
  ['/wiki-editor.js', 'wiki-editor.js'],
  ['/wiki-editor-config.js', 'wiki-editor-config.js'],
  ['/wiki-editor-settings.js', 'wiki-editor-settings.js'],
  ['/wiki-block-schema.js', 'wiki-block-schema.js'],
  ['/wiki-blocks.js', 'wiki-blocks.js'],
  ['/wiki-blocks-extra.js', 'wiki-blocks-extra.js'],
  ['/vendor/yaml/yaml.min.js', path.join('vendor','yaml','yaml.min.js')],
  ['/vendor/bootstrap/bootstrap.min.js', path.join('vendor', 'bootstrap', 'bootstrap.min.js')],
  ['/vendor/react-toastify/react-toastify.min.js', path.join('vendor', 'react-toastify', 'react-toastify.min.js')],
  ['/admin-updates.js', 'admin-updates.js'],
  ['/maintenance.js', 'maintenance.js'],
  ['/installer.js', 'installer.js'],
]);
const documents = new Map([
  ['/index.html', 'index.html'],
  ['/installer.html', 'installer.html'],
  ['/already_installed.html', 'already_installed.html'],
  ['/maintenance.html', 'maintenance.html'],
  ...['wiki', 'profile', 'settings', 'login', 'register', 'reset', 'verify', '2fa', 'admin'].map(name => ['/' + name + '.html', name + '.html']),
]);
const styles = new Map([
  ['/buttons.css', 'buttons.css'],
  ['/errors.css', 'errors.css'],
  ['/styles.css', 'styles.css'],
  ['/public/shared/public-ui.css', path.join('public', 'shared', 'public-ui.css')],
  ['/public/shared/migration-ui.css', path.join('public', 'shared', 'migration-ui.css')],
  ['/public/view/view.css', path.join('public', 'view', 'view.css')],
  ['/public/profile/profile.css', path.join('public', 'profile', 'profile.css')],
  ['/public/user_settings/user-settings.css', path.join('public', 'user_settings', 'user-settings.css')],
  ['/switches.css', 'switches.css'],
  ['/wiki-blocks.css', 'wiki-blocks.css'],
  ['/vendor/wiki/katex.min.css', path.join('vendor','wiki','katex.min.css')],
  ['/vendor/bootstrap/dialog.css', path.join('vendor', 'bootstrap', 'dialog.css')],
  ['/maintenance.css', 'maintenance.css'],
  ['/installer.css', 'installer.css'],
  ['/vendor/fontawesome/css/all.min.css', path.join('vendor', 'fontawesome', 'css', 'all.min.css')],
  ['/vendor/flyonui/flyonui.css', path.join('vendor', 'flyonui', 'flyonui.css')],
  ['/assets/dist/css/output.css', path.join('assets', 'dist', 'css', 'output.css')],
  ['/assets/dist/css/auth-pages.css', path.join('assets', 'dist', 'css', 'auth-pages.css')],
  ['/assets/dist/css/auth-form-tweaks.css', path.join('assets', 'dist', 'css', 'auth-form-tweaks.css')],
  ['/assets/dist/css/tx-react-toastify.css', path.join('assets', 'dist', 'css', 'tx-react-toastify.css')],
]);
for (const file of fs.readdirSync(path.dirname(publicFile(path.join('wiki-editor','plugins','common.js'))))) {
  if (/^[a-z0-9-]+\.js$/.test(file)) scripts.set('/wiki-editor/plugins/'+file,path.join('wiki-editor','plugins',file));
}
// TinyMCE dynamically loads only vendored files discovered at startup. Never
// resolve a request path directly against the filesystem or expose source maps.
const tinyAssets = new Map();
const tinyDirectory = path.dirname(publicFile('vendor/tinymce/8.11.0/tinymce.min.js'));
function collectTinyAssets(directory, relativeDirectory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) collectTinyAssets(absolute, relativeDirectory + '/' + entry.name);
    else if (/\.(?:min\.js|css|woff2?|ttf|svg|png)$/.test(entry.name) || (directory.includes(path.join('help','js','i18n')) && /^[a-zA-Z_-]+\.js$/.test(entry.name))) {
      const relative = relativeDirectory + '/' + entry.name;
      tinyAssets.set('/' + relative, absolute);
    }
  }
}
collectTinyAssets(tinyDirectory, 'vendor/tinymce/8.11.0');
collectTinyAssets(path.dirname(publicFile('vendor/wiki/math.min.js')), 'vendor/wiki');
for(const [url]of tinyAssets)if(url.startsWith('/vendor/wiki/')&&url.endsWith('.min.js')){scripts.set(url,url.slice(1).split('/').join(path.sep));tinyAssets.delete(url);}
const cache = new Map();
const assetTransformVersion = 'first-party-js-obfuscation-v1';
const frontendChunks = path.dirname(publicFile(path.join('public', 'shared', 'chunks', 'entry.js')));
if (fs.existsSync(frontendChunks)) for (const name of fs.readdirSync(frontendChunks)) {
  if (/^[A-Za-z0-9_-]+\.js$/.test(name))
    scripts.set('/public/shared/chunks/' + name, path.join('public','shared','chunks',name));
}
const encodedAssets = new Map();
const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);
let revisionPromise;

function publicAssetRevision() {
  if (!revisionPromise) revisionPromise = (async () => {
    const files = [...new Set([...scripts.values(), ...styles.values()])].sort();
    const hash = crypto.createHash('sha256');
    hash.update(assetTransformVersion).update('\0');
    for (const file of files) hash.update(file).update('\0').update(await fs.promises.readFile(publicFile(file))).update('\0');
    return hash.digest('hex').slice(0, 16);
  })().catch(error => { revisionPromise = null; throw error; });
  return revisionPromise;
}

function revisionPath(url, revision) {
  return url.replace(/\.(js|css)$/, `-${revision}.$1`);
}

function originalAssetPath(pathname) {
  const original = pathname.replace(/-[a-f0-9]{16}(\.(?:js|css))$/, '$1');
  return original !== pathname && (scripts.has(original) || styles.has(original) || original === '/vendor/prism/prism.js') ? original : null;
}

function encodedAsset(body, encoding) {
  const key = encoding + ':' + crypto.createHash('sha256').update(body).digest('hex');
  if (!encodedAssets.has(key)) {
    const compressed = encoding === 'br'
      ? brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
      : gzip(body, { level: 6 });
    encodedAssets.set(key, compressed);
    compressed.catch(() => encodedAssets.delete(key));
    if (encodedAssets.size > 32) encodedAssets.delete(encodedAssets.keys().next().value);
  }
  return encodedAssets.get(key);
}

async function sendAsset(req, res, body) {
  res.vary('Accept-Encoding');
  res.set('ETag', 'W/"' + crypto.createHash('sha256').update(body).digest('base64url') + '"');
  const encoding = req.acceptsEncodings('br', 'gzip', 'identity');
  if (!encoding) return res.sendStatus(406);
  if (encoding === 'identity' || (Buffer.byteLength(body) < 1024 && req.acceptsEncodings('identity')))
    return res.send(body);
  const compressed = await encodedAsset(body, encoding);
  res.set('Content-Encoding', encoding);
  return res.send(compressed);
}

async function preparePublicAssets({ installer = false } = {}) {
  const files = installer
    ? [['installer.html', 'html'], ['already_installed.html', 'html'], ['installer.js', 'js'], ['installer.css', 'css']]
    : [[documents.get('/index.html'), 'html'], [scripts.get('/app.js'), 'js'], ['dialog.js', 'js'], ['notifications.js', 'js'], ['file-upload.js', 'js'], ['pagination.js', 'js'], [scripts.get('/vendor/bootstrap/bootstrap.min.js'), 'js'], [scripts.get('/vendor/react-toastify/react-toastify.min.js'), 'js'], [styles.get('/vendor/bootstrap/dialog.css'), 'css'], ['styles.css', 'css'], ['switches.css', 'css'], ['error-screen.js', 'js'], ['errors.css', 'css'], [styles.get('/vendor/fontawesome/css/all.min.css'), 'css'], [styles.get('/assets/dist/css/tx-react-toastify.css'), 'css'], [styles.get('/vendor/flyonui/flyonui.css'), 'css'], [styles.get('/assets/dist/css/output.css'), 'css'], [styles.get('/assets/dist/css/auth-pages.css'), 'css'], [styles.get('/assets/dist/css/auth-form-tweaks.css'), 'css']];
  if(!installer)files.push(
    ['wiki-blocks.css','css'],
    ['wiki-block-schema.js','js'],
    ['wiki-editor-config.js','js'],
    ['wiki-editor-settings.js','js'],
    ['wiki-blocks-extra.js','js'],
    ['wiki-blocks.js','js'],
    [styles.get('/public/shared/migration-ui.css'), 'css'],
    [scripts.get('/public/user_settings/profile-ui.js'), 'js'],
    [scripts.get('/public/profile/public-profile.js'), 'js'],
    [styles.get('/public/shared/public-ui.css'), 'css'],
    [styles.get('/public/view/view.css'), 'css'],
    [styles.get('/public/profile/profile.css'), 'css'],
    [styles.get('/public/user_settings/user-settings.css'), 'css'],
  );
  await Promise.all(files.map(async ([file, type]) => {
    const body = await compiledAsset(file, type);
    if (type !== 'html' && Buffer.byteLength(body) >= 1024)
      await Promise.all([encodedAsset(body, 'br'), encodedAsset(body, 'gzip')]);
  }));
}
const options = {
  target: 'browser',
  compact: true,
  minify: true,
  renameVariables: true,
  renameGlobals: true,
  stringConcealing: false,
  controlFlowFlattening: 0,
  pack: false,
};
// Keep names obfuscated without expensive transforms on the first use of a tool.

function composeAppScript(appSource, updatesSource) {
  return `(function(){\n${updatesSource}\n})();\n${appSource}`;
}

function invalidStaticPath(pathname) {
  return (
    pathname.includes('\\') ||
    pathname.includes(':') ||
    pathname.includes('~') ||
    pathname.split('/').some((part) => part === '.' || part === '..' || /[. ]$/.test(part))
  );
}

async function obfuscateScript(source, isolate = false) {
  const licensePattern = /\/\*![\s\S]*?\*\/|\/\*\*[\s\S]*?@license[\s\S]*?\*\//gi;
  const licenseNotices = [...new Set(source.match(licensePattern) || [])];
  const code = source.replace(licensePattern, '');
  const input = isolate ? `(function(){\n${code}\n})();` : code;
  const result = await obfuscate(input, options);
  return `${licenseNotices.length ? `${licenseNotices.join('\n')}\n` : ''}${result.code}`;
}

async function compiledAsset(file, type) {
  const key = `${type}:${file}`;
  const filePath = publicFile(file);
  const stat = await fs.promises.stat(filePath);
  const isAppScript = file === scripts.get('/legacy-app.js');
  const dependency = isAppScript ? 'error-screen.js' : file === 'styles.css' ? 'errors.css' : null;
  const dependencyStat = dependency && await fs.promises.stat(publicFile(dependency));
  const signature = `${stat.size}:${stat.mtimeMs}:${dependencyStat ? `${dependencyStat.size}:${dependencyStat.mtimeMs}` : ''}`;
  const cached = cache.get(key);
  if (!cached || cached.signature !== signature) {
    const compilation = (async () => {
      let source = await fs.promises.readFile(filePath);
      // Error screens must work with older HTML shells and blocked standalone assets.
      if (dependency) {
        const shared = await fs.promises.readFile(publicFile(dependency));
        source = isAppScript
          ? Buffer.from(`${shared.toString('utf8')}\n;\n${source.toString('utf8')}`)
          : Buffer.from(`${source.toString('utf8')}\n${shared.toString('utf8')}`);
      }
      if (type === 'html') {
        return minify(source.toString('utf8'), {
          collapseWhitespace: true,
          conservativeCollapse: true,
          removeComments: true,
        });
      }
      if (type === 'css')
        return lightningcss.transform({ filename: file, code: source, minify: true }).code.toString('utf8');
      if (
        file === path.join('vendor', 'yaml', 'yaml.min.js') ||
        file === path.join('vendor', 'react-toastify', 'react-toastify.min.js') ||
        file.startsWith(path.join('vendor', 'wiki') + path.sep) ||
        file === scripts.get('/public/shared/frontend.js')
      ) return source.toString('utf8');
      return obfuscateScript(source.toString('utf8'), !file.startsWith('vendor'));
    })();
    const entry = { signature, compilation };
    cache.set(key, entry);
    compilation.catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
    });
  }
  return cache.get(key).compilation;
}

async function appScriptVersion() {
  const sources = await Promise.all([scripts.get('/app.js'), 'error-screen.js'].map(file => fs.promises.readFile(publicFile(file))));
  const hash = crypto.createHash('sha256');
  hash.update(assetTransformVersion).update('\0');
  for (const source of sources) hash.update(source).update('\0');
  return hash.digest('hex').slice(0, 16);
}

function sendPublicHtml(file, transformHtml) {
  if (![...documents.values()].includes(file)) throw new Error('Unknown public HTML file');
  return async (req, res, next) => {
    try {
      const route = req.path || '';
      const template = file !== 'index.html' ? file
        : /^\/admin(?:\/|$)/.test(route) ? 'admin.html'
        : /^\/(?:settings|account)(?:\/|$)/.test(route) ? 'settings.html'
        : /^\/(?:profile|user)(?:\/|$)/.test(route) ? 'profile.html'
        : /^\/login(?:\/|$)/.test(route) ? 'login.html'
        : /^\/register(?:\/|$)/.test(route) ? 'register.html'
        : /^\/(?:reset|change-password)(?:\/|$)/.test(route) ? 'reset.html'
        : /^\/verify(?:\/|$)/.test(route) ? 'verify.html'
        : /^\/two-factor(?:-setup)?(?:\/|$)/.test(route) ? '2fa.html' : file;
      let body = await compiledAsset(template, 'html');
      if (transformHtml) {
        const transformed = await transformHtml(body, req);
        if (typeof transformed === 'string') body = transformed;
        else if (transformed && typeof transformed.html === 'string') {
          body = transformed.html;
          if (Number.isInteger(transformed.status) && transformed.status >= 100 && transformed.status <= 599)
            res.status(transformed.status);
        }
      }
      if (file === 'index.html') {
        const version = await appScriptVersion();
        let replaced = false;
        body = body.replace(/src=(['"])\/app\.js(?:\?[^'"]*)?\1/i, (_match, quote) => {
          replaced = true;
          return `src=${quote}/app-${version}.js${quote}`;
        });
        if (!replaced) throw new Error('The public page template is missing its app script.');
      }
      const revision = await publicAssetRevision();
      body = body.replace(/<html\b/i, `<html data-asset-revision="${revision}"`);
      body = body.replace(/\b(src|href)=(['"])([^'"]+)\2/gi, (match, attribute, quote, url) => {
        if (url === '/app.js' || (!scripts.has(url) && !styles.has(url))) return match;
        return `${attribute}=${quote}${revisionPath(url, revision)}${quote}`;
      });
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.type('html').send(body);
    } catch (error) {
      return next(error);
    }
  };
}

function sendStandaloneUpdaterHtml() {
  return sendPublicHtml('maintenance.html', (html) => {
    const assets =
      '<link rel="stylesheet" href="/vendor/fontawesome/css/all.min.css">' +
      '<link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/vendor/flyonui/flyonui.css">' +
      '<link rel="stylesheet" href="/assets/dist/css/tx-react-toastify.css">' +
      '<link rel="stylesheet" href="/vendor/bootstrap/dialog.css">' +
      '<script src="/vendor/bootstrap/bootstrap.min.js" defer></script>' +
      '<script src="/vendor/react-toastify/react-toastify.min.js" defer></script>' +
      '<script src="/dialog.js" defer></script>' +
      '<script src="/notifications.js" defer></script>' +
      '<script src="/file-upload.js" defer></script>' +
      '<script src="/pagination.js" defer></script>' +
      '<script src="/admin-updates.js" defer></script>';
    const body =
      '<body class="maintenance-body standalone-updater-page">' +
      '<main class="standalone-updater-shell">' +
      '<header class="standalone-updater-header">' +
      '<a class="standalone-updater-brand" href="/admin"><span aria-hidden="true">T</span><strong>Teralth Studio</strong></a>' +
      '<div class="standalone-updater-title"><h1 data-es="Actualizador" data-en="System updater">System updater</h1>' +
      '<p data-es="Actualiza el sistema desde una página independiente." data-en="Update the system from this separate page.">Update the system from this separate page.</p></div>' +
      '<div class="standalone-updater-actions"><button class="standalone-updater-language" id="updateLanguageToggle" type="button">ES</button>' +
      '<a class="standalone-updater-back" href="/admin/updates"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> <span data-es="Volver a administración" data-en="Back to administration">Back to administration</span></a></div>' +
      '</header><div class="standalone-updater-error" id="updatePageError" role="alert" hidden></div>' +
      '<div class="standalone-updater-content" id="updateApp"></div></main>';
    html = html.replace(/<title>[^<]*<\/title>/i, '<title>System updater</title>');
    const headEnd = html.toLowerCase().indexOf('</head>');
    if (headEnd < 0) throw new Error('The standalone updater page template is invalid.');
    html = html.slice(0, headEnd) + assets + html.slice(headEnd);
    const bodyStart = html.toLowerCase().indexOf('<body');
    const bodyOpenEnd = html.indexOf('>', bodyStart);
    const bodyEnd = html.toLowerCase().lastIndexOf('</body>');
    if (bodyStart < 0 || bodyOpenEnd < 0 || bodyEnd < 0)
      throw new Error('The standalone updater page template is invalid.');
    return html.slice(0, bodyStart) + body + html.slice(bodyEnd);
  });
}

function publicScripts(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let pathname;
  try {
    pathname = decodeURIComponent(req.path);
  } catch {
    return res.sendStatus(400);
  }
  if (invalidStaticPath(pathname)) return next();
  const key = pathname.toLowerCase();
  if (tinyAssets.has(key)) {
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(tinyAssets.get(key));
  }
  const original = originalAssetPath(key);
  // The established /app-<contenthash>.js route has its own content fingerprint.
  if (original && original !== '/app.js') {
    return publicAssetRevision().then(revision => {
      const handler = styles.has(original) ? publicStaticOnly : publicScripts;
      const url = req.url;
      req.url = original;
      const priorSet = res.set.bind(res);
      res.set = function (name, value) {
        if (typeof name === 'string' && name.toLowerCase() === 'cache-control')
          value = key === revisionPath(original, revision) ? 'public, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate';
        return priorSet(name, value);
      };
      handler(req, res, error => { req.url = url; next(error); });
    }).catch(next);
  }
  const versionedApp = key.match(/^\/app-([a-f0-9]{16})\.js$/);
  if (versionedApp) {
    return (async () => {
      const version = await appScriptVersion(),
        body = await compiledAsset(scripts.get('/app.js'), 'js');
      res.set(
        'Cache-Control',
        versionedApp[1] === version ? 'public, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate',
      );
      return sendAsset(req, res.type('js'), body);
    })().catch(next);
  }
  if (key === '/vendor/prism/prism.js') {
    if (!cache.has('prism-bundle')) {
      const compilation = prismBundle().then(source => obfuscateScript(source));
      cache.set('prism-bundle', { compilation });
      compilation.catch(() => cache.delete('prism-bundle'));
    }
    return cache.get('prism-bundle').compilation
      .then((body) => {
        res.set('Cache-Control', 'no-cache');
        return sendAsset(req, res.type('js'), body);
      })
      .catch(next);
  }
  const file = scripts.get(key);
  if (file) {
    return compiledAsset(file, 'js')
      .then((body) => {
        res.set('Cache-Control', 'no-cache');
        return sendAsset(req, res.type('js'), body);
      })
      .catch(next);
  }
  if (
    /\.(?:js|mjs|cjs|map)$/i.test(pathname) &&
    (/^\/(?:assets|vendor|languages)\//i.test(pathname) || /^\/(?:app|admin-updates|installer|maintenance)\./i.test(pathname))
  ) {
    return res.sendStatus(404);
  }
  return next();
}

function publicStaticOnly(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  let pathname;
  try {
    pathname = decodeURIComponent(req.path).toLowerCase();
  } catch {
    return res.sendStatus(400);
  }
  if (invalidStaticPath(pathname)) return next();
  const html = documents.get(pathname);
  if (pathname === '/assets/fonts/roboto-mono-400.ttf')
    return res.type('font/ttf').set('Cache-Control', 'public, max-age=86400').send(require('./error-font').data);
  if (pathname === '/assets/fonts/license-roboto-mono')
    return res.type('text/plain').send(require('./error-font').license);
  const installerFont = pathname.match(/^\/installer\/fonts\/(ibm-plex-(?:sans|mono)-latin-(?:400|500|600)-normal\.woff2)$/);
  if (installerFont) return res.type('font/woff2').set('Cache-Control', 'public, max-age=86400')
    .sendFile(publicFile('installer/fonts/' + installerFont[1]));
  if (html) return sendPublicHtml(html)(req, res, next);
  const css = styles.get(pathname);
  if (css) {
    return compiledAsset(css, 'css')
      .then((body) => {
        res.set('Cache-Control', 'no-cache');
        return sendAsset(req, res.type('css'), body);
      })
      .catch(next);
  }
  if (/\.(?:html?|css)$/i.test(pathname) && /^\/(?:assets|vendor)\//i.test(pathname)) {
    return res.sendStatus(404);
  }
  if (/\.(?:js|mjs|cjs|map)$/i.test(pathname) && /^\/(?:assets|vendor|languages)\//i.test(pathname)) {
    return res.sendStatus(404);
  }
  if (
    ['/index.html', '/installer.html', '/installer.css', '/styles.css'].includes(pathname) ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/vendor/') ||
    pathname === '/maintenance.css'
  ) {
    return publicStatic(req, res, error => error ? next(error) : internalStatic(req, res, next));
  }
  return next();
}

const express = require('express');
const publicStatic = express.static(publicRoot, {
  index: false,
  maxAge: process.env.NODE_ENV === 'production' ? '1y' : 0,
  immutable: process.env.NODE_ENV === 'production',
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    if (/\.(?:html|json)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
});
const internalStatic = express.static(path.join(__dirname, 'default-theme', 'runtime', 'custom', 'templates', 'default', 'public'), {
  index: false, dotfiles: 'deny', etag: true,
  setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); },
});

module.exports = {
  composeAppScript,
  publicScripts,
  publicStaticOnly,
  sendPublicHtml,
  sendStandaloneUpdaterHtml,
  preparePublicAssets,
};
