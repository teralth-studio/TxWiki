'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

function buildInternalTheme(root = path.resolve(__dirname, '..')) {
  const resources = {};
  function add(key, file) {
    const content = fs.readFileSync(file);
    resources[key] = {
      sha256: crypto.createHash('sha256').update(content).digest('hex'),
      gzip: zlib.gzipSync(content).toString('base64'),
    };
  }

  for (const section of ['templates', 'panel_templates']) {
    const template = 'custom/' + section + '/default';
    const source = path.join(root, template);
    const start = section === 'templates' ? path.join(source, 'build') : path.join(source, 'public');
    function visit(directory) {
      if (fs.lstatSync(directory).isSymbolicLink()) throw new Error('DEFAULT_THEME_SYMLINK_NOT_ALLOWED');
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.name === 'README.md') continue;
        if (entry.isSymbolicLink()) throw new Error('DEFAULT_THEME_SYMLINK_NOT_ALLOWED');
        if (entry.isDirectory()) visit(file);
        else if (entry.isFile()) add(template + '/' + path.relative(source, file).split(path.sep).join('/'), file);
      }
    }
    visit(start);
  }
  function installerFiles(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const source = path.join(directory, entry.name), name = path.relative(path.join(root, 'installer'), source).split(path.sep).join('/');
      if (name === 'scripts/src' || name === 'css/source.css') continue;
      if (entry.isSymbolicLink()) throw new Error('INSTALLER_RESOURCE_SYMLINK_NOT_ALLOWED');
      if (entry.isDirectory()) installerFiles(source);
      else if (/\.(?:js|html|css|woff2)$/.test(name) || /^fonts\/LICENSE-IBM-Plex-(?:sans|mono)$/.test(name)) {
        add('installer/' + name, source);
      }
    }
  }
  installerFiles(path.join(root, 'installer'));
  const wikiAssets = 'scripts/wiki-assets';
  for (const entry of fs.readdirSync(path.join(root, wikiAssets), { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('DEFAULT_THEME_SYMLINK_NOT_ALLOWED');
    if (entry.isFile() && /^[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.js$/.test(entry.name))
      add(wikiAssets + '/' + entry.name, path.join(root, wikiAssets, entry.name));
  }
  fs.writeFileSync(path.join(root, 'scripts/default-theme/bundle.js'), "'use strict';\n// Generated from the managed Default templates. Rebuild with npm run build:assets.\nmodule.exports=" + JSON.stringify(resources) + ';\n');
  for (const directory of ['schemas', 'migrations']) {
    const source = path.join(root, 'databases', directory);
    const target = path.join(root, 'scripts', 'database-resources', directory);
    fs.mkdirSync(target, { recursive: true });
    for (const name of fs.readdirSync(source)) if (/^[A-Za-z0-9_.-]+\.sql$/.test(name)) fs.copyFileSync(path.join(source, name), path.join(target, name));
  }
}
module.exports = { buildInternalTheme };
