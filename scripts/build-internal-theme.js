'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

function buildInternalTheme(root = path.resolve(__dirname, '..')) {
  const destination = path.join(root, 'scripts', 'default-theme', 'runtime');
  if (path.dirname(path.resolve(destination)) !== path.resolve(root, 'scripts', 'default-theme'))
    throw new Error('DEFAULT_THEME_OUTPUT_INVALID');
  if (fs.existsSync(destination) && fs.lstatSync(destination).isSymbolicLink()) throw new Error('DEFAULT_THEME_SYMLINK_NOT_ALLOWED');
  fs.rmSync(destination, { recursive: true, force: true });
  const custom = path.join(root, 'custom');
  for (const section of ['templates', 'panel_templates']) {
    const source = path.join(custom, section, 'default');
    function visit(directory) {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        const relative = path.relative(source, file);
        if (relative === path.join('js', 'src') || entry.name === 'README.md') continue;
        if (entry.isSymbolicLink()) throw new Error('DEFAULT_THEME_SYMLINK_NOT_ALLOWED');
        if (entry.isDirectory()) visit(file);
        else if (entry.isFile()) {
          const target = path.join(destination, 'custom', section, 'default', relative);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.copyFileSync(file, target);
        }
      }
    }
    visit(source);
  }
  const resources = {};
  function collect(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) collect(file);
      else if (entry.isFile()) {
        const content = fs.readFileSync(file);
        resources[path.relative(destination, file).split(path.sep).join('/')] = {
          sha256: crypto.createHash('sha256').update(content).digest('hex'),
          gzip: zlib.gzipSync(content).toString('base64'),
        };
      }
    }
  }
  collect(destination);
  function installerFiles(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const source = path.join(directory, entry.name), name = path.relative(path.join(root, 'installer'), source).split(path.sep).join('/');
      if (name === 'scripts/src' || name === 'css/source.css') continue;
      if (entry.isSymbolicLink()) throw new Error('INSTALLER_RESOURCE_SYMLINK_NOT_ALLOWED');
      if (entry.isDirectory()) installerFiles(source);
      else if (/\.(?:js|html|css|woff2)$/.test(name) || /^fonts\/LICENSE-IBM-Plex-(?:sans|mono)$/.test(name)) {
        const content = fs.readFileSync(source);
        resources['installer/' + name] = { sha256: crypto.createHash('sha256').update(content).digest('hex'), gzip: zlib.gzipSync(content).toString('base64') };
      }
    }
  }
  installerFiles(path.join(root, 'installer'));
  fs.writeFileSync(path.join(root, 'scripts/default-theme/bundle.js'), "'use strict';\n// Generated from the managed Default templates. Rebuild with npm run build:assets.\nmodule.exports=" + JSON.stringify(resources) + ';\n');
  for (const directory of ['schemas', 'migrations']) {
    const source = path.join(root, 'databases', directory);
    const target = path.join(root, 'scripts', 'database-resources', directory);
    fs.mkdirSync(target, { recursive: true });
    for (const name of fs.readdirSync(source)) if (/^[A-Za-z0-9_.-]+\.sql$/.test(name)) fs.copyFileSync(path.join(source, name), path.join(target, name));
  }
}
module.exports = { buildInternalTheme };
