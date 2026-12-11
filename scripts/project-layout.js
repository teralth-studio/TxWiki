'use strict';

const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const templates = path.join(root, 'custom', 'templates');
const panelTemplates = path.join(root, 'custom', 'panel_templates');
const installer = path.join(root, 'installer');

// Logical asset URLs remain stable when files move between releases.
function publicFile(file, { projectRoot = root, output = false } = {}) {
  if (typeof file !== 'string' || !file || path.isAbsolute(file) || file.includes('\\') && path.sep !== '\\' ||
      file.split(/[\\/]/).some(part => !part || part === '.' || part === '..' || part.includes(':')))
    throw new Error('PUBLIC_ASSET_PATH_INVALID');
  const normalized = file.split(path.sep).join('/');
  let relative;
  if (/^wiki-build\/wiki-assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.js$/.test(normalized))
    relative = 'scripts/wiki-assets/' + path.posix.basename(normalized);
  else if (normalized.startsWith('installer/')) relative = normalized;
  else if (normalized === 'installer.html' || normalized === 'installer.js' || normalized === 'already_installed.html') relative = 'installer/' + normalized;
  else if (normalized === 'installer.css') relative = 'installer/css/' + normalized;
  else {
    const panelAsset = /^(?:legacy-app|legacy-shell|admin-updates|account-auth|dialog|error-screen|file-upload|notifications|pagination|theme-bootstrap|wiki-blocks(?:-extra)?|wiki-block-schema|wiki-editor(?:-config|-settings)?)\.js$/.test(normalized)
      || normalized === 'admin.html'
      || /^(?:styles|buttons|errors|switches|wiki-blocks|updater-page)\.css$/.test(normalized)
      || normalized.startsWith('wiki-editor/')
      || normalized.startsWith('vendor/')
      || normalized.startsWith('assets/');
    const base = 'custom/' + (panelAsset ? 'panel_templates' : 'templates') + '/default/';
    const type = /\.css$/.test(normalized) ? 'css/' : /\.js$/.test(normalized) || normalized.startsWith('wiki-editor/') ? 'js/' : 'public/';
    relative = base + (normalized.startsWith('wiki-build/') ? 'build/' + normalized.slice(11)
      : normalized === 'index.html' ? 'build/index.html'
      : (normalized.startsWith('vendor/') || normalized.startsWith('assets/fonts/') ? 'public/' : type) + normalized);

  }
  const target = path.join(projectRoot, relative);
  if (output || fs.existsSync(target)) return target;
  const internal = path.join(projectRoot, 'scripts', 'default-theme', 'runtime', relative);
  const restored = require('./layout-fallback').materializeAsset(projectRoot, relative);
  if (restored) return restored;
  if (fs.existsSync(internal)) return internal;
  if (relative.startsWith('scripts/wiki-assets/')) {
    const legacy = path.join(projectRoot, 'custom/templates/default/build/wiki-assets', path.posix.basename(relative));
    if (fs.existsSync(legacy)) return legacy;
  }
  // Compatibility for old installation trees and isolated package fixtures.
  return path.join(projectRoot, 'public', file);
}

module.exports = { root, templates, panelTemplates, installer, publicFile };
