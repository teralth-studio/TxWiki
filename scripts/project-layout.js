'use strict';

const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const templates = path.join(root, 'custom', 'templates');
const panelTemplates = path.join(root, 'custom', 'panel_templates');
const installer = path.join(root, 'installer');

const panelFiles = new Set([
  'legacy-app.js', 'legacy-shell.js', 'admin-updates.js', 'account-auth.js',
  'dialog.js', 'error-screen.js', 'file-upload.js', 'notifications.js',
  'pagination.js', 'theme-bootstrap.js', 'wiki-blocks.js', 'wiki-blocks-extra.js',
  'wiki-block-schema.js', 'wiki-editor.js', 'wiki-editor-config.js', 'wiki-editor-settings.js',
  'admin.html', 'styles.css', 'buttons.css', 'errors.css', 'switches.css',
  'wiki-blocks.css', 'updater-page.css',
]);
const moduleHashCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

// Logical asset URLs remain stable when files move between releases.
function publicFile(file, { projectRoot = root, output = false } = {}) {
  if (typeof file !== 'string' || !file || path.isAbsolute(file) || (path.sep !== '\\' && file.includes('\\')))
    throw new Error('PUBLIC_ASSET_PATH_INVALID');
  const normalized = file.split(path.sep).join('/');
  const parts = normalized.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.includes(':') || part.includes('\0')))
    throw new Error('PUBLIC_ASSET_PATH_INVALID');

  let relative;
  if (parts.length === 3 && parts[0] === 'wiki-build' && parts[1] === 'wiki-assets' && isWikiModule(parts[2]))
    relative = 'scripts/wiki-assets/' + parts[2];
  else if (normalized.startsWith('installer/')) relative = normalized;
  else if (normalized === 'installer.html' || normalized === 'installer.js' || normalized === 'already_installed.html') relative = 'installer/' + normalized;
  else if (normalized === 'installer.css') relative = 'installer/css/' + normalized;
  else {
    const editorAsset = normalized.startsWith('wiki-editor/');
    const panelAsset = panelFiles.has(normalized) || editorAsset ||
      normalized.startsWith('vendor/') || normalized.startsWith('assets/');
    const base = 'custom/' + (panelAsset ? 'panel_templates' : 'templates') + '/default/';
    const type = normalized.endsWith('.css') ? 'css/' : normalized.endsWith('.js') || editorAsset ? 'js/' : 'public/';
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

function isWikiModule(filename) {
  const hashSeparator = filename.length - 12;
  if (hashSeparator < 1 || filename[hashSeparator] !== '-' || !filename.endsWith('.js')) return false;
  const stem = filename.slice(0, hashSeparator);
  const hash = filename.slice(hashSeparator + 1, -3);
  return Array.from(stem).every(character => character === '.' || moduleHashCharacters.includes(character)) &&
    Array.from(hash).every(character => moduleHashCharacters.includes(character));
}

module.exports = { root, templates, panelTemplates, installer, publicFile };
