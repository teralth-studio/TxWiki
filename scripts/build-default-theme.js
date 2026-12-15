const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function build() {
  const root = path.resolve(__dirname, '..');
  execFileSync(process.execPath, [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'build', '--config', path.join(root, 'custom', 'templates', 'default', 'vite.config.mts'),
  ], { cwd: root, stdio: 'inherit' });
  const panel = path.join(root, 'custom/panel_templates/default/public');
  fs.mkdirSync(panel, { recursive: true });
  const html = fs.readFileSync(path.join(root, 'custom/templates/default/build/index.html'), 'utf8');
  fs.writeFileSync(path.join(panel, 'admin.html'), html.replace('<html ', '<html data-txwiki-surface="admin" '));
  const generated = path.join(root, 'custom/templates/default/build/wiki-assets');
  const scripts = path.join(root, 'scripts/wiki-assets');
  const isModule = name => /^[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.js$/.test(name);
  const modules = fs.readdirSync(generated, { withFileTypes: true })
    .filter(entry => entry.isFile() && isModule(entry.name)).map(entry => entry.name);
  if (!modules.length) throw new Error('The public frontend build did not produce JavaScript.');
  fs.mkdirSync(scripts, { recursive: true });
  if (fs.lstatSync(scripts).isSymbolicLink()) throw new Error('WIKI_ASSETS_SYMLINK_NOT_ALLOWED');
  for (const name of modules) fs.renameSync(path.join(generated, name), path.join(scripts, name));
  const current = new Set(modules);
  for (const entry of fs.readdirSync(scripts, { withFileTypes: true })) {
    if (entry.isFile() && isModule(entry.name) && !current.has(entry.name)) fs.unlinkSync(path.join(scripts, entry.name));
  }
}

if (require.main === module) build();
module.exports = { build };
