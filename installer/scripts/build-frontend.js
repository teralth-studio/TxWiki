'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '../..');

function build({ check = false } = {}) {
  const sourceRoot = path.join(__dirname, 'src');
  const result = esbuild.buildSync({ entryPoints: [path.join(sourceRoot, 'main.tsx')], outfile: path.join(root, 'installer/installer.js'),
    bundle: true, format: 'iife', jsx: 'automatic', minify: true, sourcemap: false,
    alias: { '@': sourceRoot, 'react-toastify': 'react-toastify/unstyled' },
    target: ['chrome120', 'firefox120', 'safari17'], define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'inline', write: !check });
  if (check) return result;
  const fonts = path.join(root, 'installer/fonts'); fs.mkdirSync(fonts, { recursive: true });
  for (const [family, weights] of [['sans', [400, 500, 600]], ['mono', [400, 500]]]) {
    for (const weight of weights) {
      const name = `ibm-plex-${family}-latin-${weight}-normal.woff2`;
      fs.copyFileSync(path.join(root, 'node_modules/@fontsource/ibm-plex-' + family, 'files', name), path.join(fonts, name));
    }
    fs.copyFileSync(path.join(root, 'node_modules/@fontsource/ibm-plex-' + family, 'LICENSE'), path.join(fonts, 'LICENSE-IBM-Plex-' + family));
  }
  execFileSync(process.execPath, [path.join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'), '-i', path.join(root, 'installer/css/source.css'), '-o', path.join(root, 'installer/css/installer.css'), '--minify'], { cwd: root, stdio: 'inherit' });
  const html = installed => '<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#1a1b1f"><title>TxWiki installer</title><link rel="stylesheet" href="/installer.css"><script src="/installer.js" defer></script></head><body data-installed="' + installed + '"><div id="installer-root"></div></body></html>\n';
  fs.writeFileSync(path.join(root, 'installer/installer.html'), html(false));
  fs.writeFileSync(path.join(root, 'installer/already_installed.html'), html(true));
}
module.exports = { build };
if (require.main === module) build({ check: process.argv.includes('--check') });
