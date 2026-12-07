'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const postcss = require('postcss');
const esbuild = require('esbuild');
const { publicFile } = require('./project-layout');

const projectRoot = path.resolve(__dirname, '..');
const themeRoot = path.join(projectRoot, 'custom', 'templates', 'default', 'js', 'src');
const cli = path.join(projectRoot, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');
const publicRoot = path.join(projectRoot, 'custom', 'templates', 'default', 'public');
const generatedRoot = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'txwiki-theme-assets-'));
const output = path.join(generatedRoot, 'shared', 'migration-ui.css');
const fontNames = ['dm-sans-latin-wght-normal.woff2', 'manrope-latin-wght-normal.woff2'];
const scope = 'body[data-tx-frontend]';

function buildReferencePages() {
  const source = `import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server';
    import { Showcase } from './custom/templates/default/js/src/shared/Showcase';
    const pages = {wiki: renderToStaticMarkup(<Showcase initialSurface="wiki" />), profile: renderToStaticMarkup(<Showcase initialSurface="profile" />), settings: renderToStaticMarkup(<Showcase initialSurface="settings" />)};
    process.stdout.write(JSON.stringify(pages));`;
  const compilation = esbuild.buildSync({stdin:{contents:source,resolveDir:projectRoot,loader:'tsx'},bundle:true,platform:'node',packages:'external',format:'cjs',write:false,jsx:'automatic',loader:{'.png':'dataurl'},logLevel:'silent'});
  const result = spawnSync(process.execPath, ['-'], {cwd:projectRoot,input:compilation.outputFiles[0].text,encoding:'utf8',maxBuffer:8*1024*1024});
  if (result.status !== 0) throw new Error('Could not render editable theme reference pages: ' + result.stderr);
  const directory = path.join(generatedRoot,'shared','reference'); fs.mkdirSync(directory,{recursive:true});
  const referenceStyles = [output, ...['shared/public-ui.css','view/view.css','profile/profile.css','user_settings/user-settings.css'].map(file => path.join(generatedRoot,file))];
  fs.writeFileSync(path.join(directory,'styles.css'), referenceStyles.map(file => fs.readFileSync(file,'utf8')).join('\n'));
  const stylesheet = path.relative(path.dirname(publicFile('public/shared/reference/wiki.html',{output:true})), publicFile('public/shared/reference/styles.css',{output:true})).split(path.sep).join('/');
  for (const [name,html] of Object.entries(JSON.parse(result.stdout)))
    fs.writeFileSync(path.join(directory,name+'.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TxWiki '+name+' reference</title><link rel="stylesheet" href="'+stylesheet+'"></head><body data-tx-frontend="'+name+'" class="light">'+html+'</body></html>');
}

function scopedSelector(selector) {
  const value = selector.trim();
  if (value.startsWith(':root')) return value.replace(/^:root/, scope);
  if (/^\.dark(?=$|[\s.#:[>+~])/.test(value)) return value.replace(/^\.dark/, `${scope}:not(.light)`);
  if (/^body\.dark(?=$|[\s.#:[>+~])/i.test(value))
    return value.replace(/^body\.dark/i, `${scope}:not(.light)`);
  if (/^body(?=$|[\s.#:[>+~])/i.test(value)) return value.replace(/^body\b/i, scope);
  if (/^html(?=$|[\s.#:[>+~])/i.test(value)) return value.replace(/^html\b/i, scope);
  if (value === '*') return `${scope} *`;
  if (/^::?(?:before|after)$/.test(value)) return `${scope} *${value}`;
  if (value === '::backdrop') return `${scope}::backdrop`;
  return `${scope} ${value}`;
}

function updateFontUrls(css) {
  for (const name of fontNames) {
    const source = path.join(themeRoot, 'shared', 'fonts', name);
    const bytes = fs.readFileSync(source);
    const revision = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    const target = publicFile(path.join('assets', 'fonts', name), { output: true });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes);
    for (const url of [`/public/shared/fonts/${name}`, `./fonts/${name}`, `/assets/fonts/${name}`])
      css = css.replaceAll(url, `/assets/fonts/${name}?v=${revision}`);
  }
  return css;
}

function scopeStylesheet(css) {
  const root = postcss.parse(css);
  root.walkRules((rule) => {
    for (let parent = rule.parent; parent && parent.type !== 'root'; parent = parent.parent) {
      if (parent.type === 'atrule' && /keyframes$/i.test(parent.name)) return;
    }
    rule.selectors = rule.selectors.map(scopedSelector);
  });
  return updateFontUrls(root.toString());
}

function build() {
  if (!fs.existsSync(cli)) throw new Error('Tailwind CLI is not installed; install the declared project dependencies.');
  const generatedFiles = [
    ['shared/public-ui.css', 'shared/public-ui.css'],
    ['public/view.css', 'view/view.css'],
    ['public_profile/profile.css', 'profile/profile.css'],
    ['profile_settings/user-settings.css', 'user_settings/user-settings.css'],
  ];
  for (const [source, target] of generatedFiles) {
    const destination = path.join(generatedRoot, ...target.split('/'));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    let content = fs.readFileSync(path.join(themeRoot, ...source.split('/')), 'utf8');
    if (source === 'public/view.css') content += '\n' + fs.readFileSync(path.join(themeRoot, 'public/document.css'), 'utf8');
    fs.writeFileSync(destination, source.endsWith('.css') ? updateFontUrls(content) : content);
  }
  esbuild.buildSync({
    entryPoints: {
      'shared/frontend': path.join(themeRoot, 'shared', 'production.tsx'),
    },
    outdir: generatedRoot, bundle: true, format: 'iife',
    jsx: 'automatic', minify: true, sourcemap: false,
    chunkNames: 'shared/chunks/[name]-[hash]', target: ['chrome120','firefox120','safari17'],
    define: {'process.env.NODE_ENV':'"production"'}, legalComments: 'inline',
  });
  // Keep established asset URLs parseable by installed updater versions. The
  // production entry contains the three surfaces and shares one React context.
  for (const target of ['view/wiki.js', 'profile/public-profile.js', 'user_settings/profile-ui.js']) {
    const destination = path.join(generatedRoot, target);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, "/* Loaded by /public/shared/frontend.js. */\n");
  }
  const chunks = path.resolve(generatedRoot, 'shared', 'chunks');
  if (!chunks.startsWith(path.resolve(generatedRoot) + path.sep)) throw new Error('Invalid generated asset directory');
  fs.rmSync(chunks, { recursive: true, force: true });
  const result = spawnSync(process.execPath, [
    cli,
    '--input', path.join('shared', 'styles.css'),
    '--output', path.join('shared', 'migration-ui.raw.css'),
    '--minify',
  ], { cwd: themeRoot, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'Tailwind CSS compilation failed.');
  try {
    const rawPath = path.join(themeRoot, 'shared', 'migration-ui.raw.css');
    const css = scopeStylesheet(fs.readFileSync(rawPath, 'utf8'));
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, css);
    buildReferencePages();
  } finally {
    fs.rmSync(path.join(themeRoot, 'shared', 'migration-ui.raw.css'), { force: true });
  }
  function publish(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const source = path.join(directory, entry.name);
      if (entry.isDirectory()) publish(source);
      else {
        const logical = path.join('public', path.relative(generatedRoot, source));
        const target = publicFile(logical, { output: true });
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target);
      }
    }
  }
  publish(generatedRoot);
  if (path.dirname(generatedRoot) !== require('node:os').tmpdir() || !path.basename(generatedRoot).startsWith('txwiki-theme-assets-'))
    throw new Error('Invalid temporary asset directory');
  fs.rmSync(generatedRoot, { recursive: true, force: true });
}

if (require.main === module) {
  try {
    build();
    console.log('Built the default theme migration stylesheet.');
  } catch (error) {
    console.error(`Default theme build failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { build };
