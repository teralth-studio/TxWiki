'use strict';

const fs = require('node:fs');
const path = require('node:path');

function ensureEmailTemplates(root = path.resolve(__dirname, '..')) {
  const defaults = path.join(root, 'scripts', 'default-emails');
  const destination = path.join(root, 'emails');
  fs.mkdirSync(destination, { recursive: true, mode: 0o750 });
  if (!fs.lstatSync(destination).isDirectory() || fs.lstatSync(destination).isSymbolicLink())
    throw new Error('EMAIL_DIRECTORY_INVALID');
  for (const name of fs.readdirSync(defaults)) {
    if (!/^[a-z0-9_-]+\.html$/.test(name)) continue;
    const source = path.join(defaults, name);
    if (!fs.lstatSync(source).isFile() || fs.lstatSync(source).isSymbolicLink())
      throw new Error('EMAIL_DEFAULT_INVALID');
    try {
      fs.copyFileSync(source, path.join(destination, name), fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const existing = fs.lstatSync(path.join(destination, name));
    if (!existing.isFile() || existing.isSymbolicLink()) throw new Error('EMAIL_TEMPLATE_INVALID');
  }
}

module.exports = { ensureEmailTemplates };
