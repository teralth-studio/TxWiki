const path = require('node:path');
const { execFileSync } = require('node:child_process');

function build() {
  const root = path.resolve(__dirname, '..');
  execFileSync(process.execPath, [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'build', '--config', path.join(root, 'custom', 'templates', 'default', 'vite.config.mts'),
  ], { cwd: root, stdio: 'inherit' });
}

if (require.main === module) build();
module.exports = { build };
