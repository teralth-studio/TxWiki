'use strict';
const fs = require('node:fs');
const path = require('node:path');

async function build() {
  const root = path.resolve(__dirname, '..');
  const defaultEmails = path.join(root, 'scripts/default-emails');
  fs.mkdirSync(defaultEmails, { recursive: true });
  for (const name of fs.readdirSync(path.join(root, 'emails'))) {
    if (!/^[a-z0-9_-]+\.html$/.test(name)) continue;
    const source = path.join(root, 'emails', name);
    const stat = fs.lstatSync(source);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('EMAIL_DEFAULT_INVALID');
    fs.copyFileSync(source, path.join(defaultEmails, name));
  }
  require('./build-default-theme').build();
  require('../installer/scripts/build-frontend').build();
  require('./build-internal-theme').buildInternalTheme(root);
  await require('./theme-source-package').writeThemeSourceArchive(root);
}

build().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
