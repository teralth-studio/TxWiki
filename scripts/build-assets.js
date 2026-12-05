const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const { publicFile } = require('./project-layout');
const asset = file => publicFile(file.replace(/^public\//, ''), { output: true });
const defaultEmails = path.join(root, 'scripts', 'default-emails');
fs.mkdirSync(defaultEmails, { recursive: true });
for (const name of fs.readdirSync(path.join(root, 'emails'))) {
  if (!/^[a-z0-9_-]+\.html$/.test(name)) continue;
  const source = path.join(root, 'emails', name);
  if (!fs.lstatSync(source).isFile() || fs.lstatSync(source).isSymbolicLink()) throw new Error('EMAIL_DEFAULT_INVALID');
  fs.copyFileSync(source, path.join(defaultEmails, name));
}
const copy = (source, destination) => {
  const target = asset(destination);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, 'node_modules', source), target);
};
// Ship the complete, pinned Community runtime locally, including its lazy resources.
const tinyRoot = asset("vendor/tinymce/8.11.0");
fs.mkdirSync(tinyRoot, { recursive: true });
for (const directory of ['icons', 'models', 'plugins', 'skins', 'themes']) {
  fs.cpSync(path.join(root, 'node_modules/tinymce', directory), path.join(tinyRoot, directory), { recursive: true, filter: source => !source.endsWith('.map') && !source.endsWith('.d.ts') && (!source.endsWith('.js') || source.endsWith('.min.js') || source.includes(path.join('help','js','i18n'))) });
}
copy('tinymce/tinymce.min.js', 'public/vendor/tinymce/8.11.0/tinymce.min.js');
copy('tinymce/license.md', 'public/vendor/tinymce/8.11.0/license.md');
// The UI uses our dictionary name "wiki". Give TinyMCE's keyboard-help
// loader a local English fallback for that name, without a failed script URL.
const helpKeyboard = fs.readFileSync(path.join(root,'node_modules/tinymce/plugins/help/js/i18n/keynav/en.js'),'utf8');
fs.writeFileSync(path.join(tinyRoot,'plugins/help/js/i18n/keynav/wiki.js'),helpKeyboard.replace('help-keynav.en','help-keynav.wiki'));
require('esbuild').buildSync({entryPoints:[path.join(root,'node_modules/yaml/browser/index.js')],outfile:asset("vendor/yaml/yaml.min.js"),bundle:true,minify:true,format:'iife',globalName:'TxYaml',footer:{js:'window.TxYaml=TxYaml;'},target:['chrome120','firefox120','safari17']});
copy('yaml/LICENSE','public/vendor/yaml/LICENSE');
// Independent lazy bundles: ordinary wiki pages do not download editor,
// diagram or formula runtimes. Every dependency is served from this host.
const bundledPackages=new Map();
for(const [name,globalName]of [['source','TxWikiSource'],['format','TxWikiFormat'],['diagram','TxWikiDiagram'],['math','TxWikiMath']]){
  // ELK is an optional Mermaid layout with a different licence. The supported
  // templates use permissive layouts; do not redistribute the ELK engine.
  const result=require('esbuild').buildSync({entryPoints:[path.join(root,'scripts/assets/editor-'+name+'-entry.js')],outfile:asset('vendor/wiki/'+name+'.min.js'),bundle:true,minify:true,format:'iife',globalName,footer:{js:'window.'+globalName+'='+globalName+';'},target:['chrome120','firefox120','safari17'],legalComments:'inline',metafile:true,alias:{'elkjs/lib/elk.bundled.js':path.join(root,'scripts/assets/optional-elk-entry.js')}});
  for(const input of Object.keys(result.metafile.inputs)){if(!input.includes('node_modules/'))continue;let folder=path.dirname(path.resolve(root,input));while(folder.startsWith(path.join(root,'node_modules'))&&!fs.existsSync(path.join(folder,'package.json')))folder=path.dirname(folder);if(!fs.existsSync(path.join(folder,'package.json')))continue;const metadata=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'));if(metadata.name)bundledPackages.set(metadata.name,{folder,version:metadata.version,license:metadata.license||'See licence file'});}
}
for(const [name,metadata]of bundledPackages){const license=fs.readdirSync(metadata.folder).find(file=>/^licen[sc]e(?:\.[a-z]+)?$/i.test(file));if(license)copy(path.relative(path.join(root,'node_modules'),path.join(metadata.folder,license)),'public/vendor/wiki/licenses/'+name.replace(/[^a-z0-9_.-]/gi,'_')+'.txt');}
fs.writeFileSync(asset("vendor/wiki/dependencies.json"),JSON.stringify([...bundledPackages].map(([name,{version,license}])=>({name,version,license})),null,2)+'\n');
const editorPlugins=fs.readdirSync(path.dirname(asset('wiki-editor/plugins/common.js'))).filter(file=>/^[a-z0-9-]+\.js$/.test(file)).sort((a,b)=>a==='common.js'?-1:b==='common.js'?1:a.localeCompare(b));
require('esbuild').buildSync({stdin:{contents:editorPlugins.map(file=>'import '+JSON.stringify(asset('wiki-editor/plugins/'+file))+';').join('\n'),resolveDir:root},outfile:asset("vendor/wiki/plugins.min.js"),bundle:true,minify:true,format:'iife',target:['chrome120','firefox120','safari17'],legalComments:'inline'});
copy('katex/dist/katex.min.css','public/vendor/wiki/katex.min.css');
fs.cpSync(path.join(root,'node_modules/katex/dist/fonts'),asset("vendor/wiki/fonts"),{recursive:true});
for(const [pkg,file]of [['codemirror','LICENSE'],['mermaid','LICENSE'],['katex','LICENSE'],['prettier','LICENSE'],['dompurify','LICENSE']])copy(pkg+'/'+file,'public/vendor/wiki/LICENSE-'+pkg);
copy('@fortawesome/fontawesome-free/css/all.min.css', 'public/vendor/fontawesome/css/all.min.css');
for (const file of ['fa-brands-400.woff2', 'fa-regular-400.woff2', 'fa-solid-900.woff2', 'fa-v4compatibility.woff2']) {
  copy(`@fortawesome/fontawesome-free/webfonts/${file}`, `public/vendor/fontawesome/webfonts/${file}`);
}
copy('@fortawesome/fontawesome-free/LICENSE.txt', 'public/vendor/fontawesome/LICENSE.txt');
require('esbuild').buildSync({
  entryPoints: [path.join(root, 'scripts/assets/react-toastify-entry.js')],
  outfile: asset("vendor/react-toastify/react-toastify.min.js"),
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: 'TxReactToastify',
  footer: { js: 'window.TxReactToastify = TxReactToastify;' },
  target: ['chrome120', 'firefox120', 'safari17'],
  legalComments: 'inline',
});
copy('react-toastify/dist/ReactToastify.css', 'public/assets/dist/css/tx-react-toastify.css');
copy('react-toastify/LICENSE', 'public/vendor/react-toastify/LICENSE-react-toastify');
copy('react/LICENSE', 'public/vendor/react-toastify/LICENSE-react');
copy('react-dom/LICENSE', 'public/vendor/react-toastify/LICENSE-react-dom');
const flyonCss = asset("vendor/flyonui/flyonui.css");
fs.mkdirSync(path.dirname(flyonCss), { recursive: true });
execFileSync(process.execPath, [
  path.join(root, 'node_modules/@tailwindcss/cli/dist/index.mjs'),
  '-i', path.join(root, 'scripts/assets/flyonui.css'),
  '-o', flyonCss,
  '--minify',
], { cwd: root, stdio: 'inherit' });
copy('flyonui/LICENSE', 'public/vendor/flyonui/LICENSE-flyonui');
copy('tailwindcss/LICENSE', 'public/vendor/flyonui/LICENSE-tailwindcss');
copy('@iconify/tailwind4/license.txt', 'public/vendor/flyonui/LICENSE-iconify');
require('esbuild').buildSync({
  entryPoints: [path.join(root, 'node_modules/bootstrap/js/dist/dialog.js')],
  outfile: asset("vendor/bootstrap/bootstrap.min.js"),
  bundle: true, minify: true, format: 'iife', globalName: 'TxBootstrap',
  footer: { js: 'window.TxBootstrap = TxBootstrap;' },
  target: ['chrome120', 'firefox120', 'safari17'], legalComments: 'inline',
});
copy('bootstrap/LICENSE', 'public/vendor/bootstrap/LICENSE');
// Ship only Dialog styles: Bootstrap's reset and unrelated components must not change the wiki.
const postcss = require('postcss');
const dialogCss = postcss.parse(fs.readFileSync(path.join(root, 'node_modules/bootstrap/dist/css/bootstrap.css'), 'utf8'));
dialogCss.walkRules(rule => { if (!rule.selector.includes('.dialog')) rule.remove(); });
dialogCss.walkAtRules(rule => { if (!rule.nodes?.length) rule.remove(); });
const dialogCssPath = asset("vendor/bootstrap/dialog.css");
fs.mkdirSync(path.dirname(dialogCssPath), { recursive: true });
fs.writeFileSync(dialogCssPath, '/*! Bootstrap 6.0.0-alpha.2 Dialog | MIT license */\n' + dialogCss.toString());
copy('@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2', 'public/assets/fonts/dm-sans-latin-wght-normal.woff2');
copy('@fontsource-variable/dm-sans/files/dm-sans-latin-wght-italic.woff2', 'public/assets/fonts/dm-sans-latin-wght-italic.woff2');
copy('@fontsource-variable/dm-sans/LICENSE', 'public/assets/fonts/LICENSE-DM-Sans');
copy('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2', 'public/assets/fonts/manrope-latin-wght-normal.woff2');
copy('@fontsource-variable/manrope/LICENSE', 'public/assets/fonts/LICENSE-Manrope');
require('./build-default-theme').build();
require('../installer/scripts/build-frontend').build();
require('./build-internal-theme').buildInternalTheme(root);
require('./theme-source-package').writeThemeSourceArchive(root).catch((error) => {
  console.error('Could not build the editable Default theme source ZIP:', error.code || 'THEME_SOURCE_BUILD_FAILED');
  process.exitCode = 1;
});
