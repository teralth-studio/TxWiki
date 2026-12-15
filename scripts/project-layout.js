'use strict';

const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const templates = path.join(root, 'custom', 'templates');
const panelTemplates = path.join(root, 'custom', 'panel_templates');
const installer = path.join(root, 'installer');
const moduleName = /^[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.js$/;

function publicFile(file, { projectRoot = root, output = false } = {}) {
  if (typeof file !== 'string' || !file || path.isAbsolute(file) || (path.sep !== '\\' && file.includes('\\')))
    throw new Error('PUBLIC_ASSET_PATH_INVALID');
  const normalized = file.split(path.sep).join('/');
  const parts = normalized.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.includes(':') || part.includes('\0')))
    throw new Error('PUBLIC_ASSET_PATH_INVALID');

  let relative;
  if (parts.length === 3 && parts[0] === 'wiki-build' && parts[1] === 'wiki-assets' && moduleName.test(parts[2]))
    relative = 'scripts/wiki-assets/' + parts[2];
  else if (normalized.startsWith('installer/')) relative = normalized;
  else if (normalized === 'installer.css') relative = 'installer/css/installer.css';
  else if (['installer.html', 'installer.js', 'already_installed.html'].includes(normalized)) relative = 'installer/' + normalized;
  else if (normalized === 'admin.html') relative = 'custom/panel_templates/default/public/admin.html';
  else if (normalized === 'index.html') relative = 'custom/templates/default/build/index.html';
  else if (normalized.startsWith('wiki-build/')) relative = 'custom/templates/default/build/' + normalized.slice(11);
  else throw new Error('PUBLIC_ASSET_PATH_INVALID');

  const target = path.join(projectRoot, relative);
  if (output || fs.existsSync(target)) return target;
  return require('./layout-fallback').materializeAsset(projectRoot, relative) || target;
}

module.exports = { root, templates, panelTemplates, installer, publicFile };
