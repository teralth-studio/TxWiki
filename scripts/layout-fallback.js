'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const expandedBundles = new Set();
const resourcePath = /^(?:(?:custom\/(?:templates|panel_templates)\/default|installer)\/[A-Za-z0-9_./-]+|scripts\/wiki-assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.js)$/;

function materializeAsset(root, relative) {
  if (!resourcePath.test(relative)
      || relative.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('DEFAULT_RESOURCE_PATH_INVALID');
  const bundle = path.join(root, 'scripts/default-theme/bundle.js');
  if (!fs.existsSync(bundle)) return null;
  const resources = require(bundle);
  const resource = resources[relative];
  if (!resource) return null;
  if (!expandedBundles.has(root)) {
    for (const name of Object.keys(resources)) {
      if (!resourcePath.test(name)
          || name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('DEFAULT_RESOURCE_PATH_INVALID');
    }
    expandedBundles.add(root);
    try { for (const name of Object.keys(resources)) materializeAsset(root, name); }
    catch (error) { expandedBundles.delete(root); throw error; }
  }
  const content = zlib.gunzipSync(Buffer.from(resource.gzip, 'base64'), { maxOutputLength: 20 * 1024 * 1024 });
  if (crypto.createHash('sha256').update(content).digest('hex') !== resource.sha256) throw new Error('DEFAULT_RESOURCE_HASH_INVALID');
  const directory = path.join(root, 'scripts/default-theme/runtime');
  let current = root;
  for (const part of path.relative(root, path.dirname(path.join(directory, relative))).split(path.sep)) {
    current = path.join(current, part);
    fs.mkdirSync(current, { recursive: true });
    const stat = fs.lstatSync(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('DEFAULT_RESOURCE_DIRECTORY_INVALID');
  }
  const target = path.join(directory, relative);
  let matches = false;
  let descriptor;
  try {
    descriptor = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    const stat = fs.fstatSync(descriptor), entry = fs.lstatSync(target);
    if (!stat.isFile() || entry.isSymbolicLink() || stat.dev !== entry.dev || stat.ino !== entry.ino)
      throw new Error('DEFAULT_RESOURCE_FILE_INVALID');
    matches = crypto.createHash('sha256').update(fs.readFileSync(descriptor)).digest('hex') === resource.sha256;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  finally { if (descriptor !== undefined) fs.closeSync(descriptor); }
  if (!matches) {
    const temporary = target + '.build-' + crypto.randomUUID();
    try { fs.writeFileSync(temporary, content, { flag: 'wx', mode: 0o640 }); fs.renameSync(temporary, target); }
    finally { try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  }
  return target;
}

function ensureDatabaseLayout(root = path.resolve(__dirname, '..')) {
  for (const directory of ['schemas', 'migrations']) {
    const source = path.join(root, 'scripts/database-resources', directory);
    if (!fs.existsSync(source)) continue;
    const destination = path.join(root, 'databases', directory);
    for (const part of ['databases', path.join('databases', directory)]) {
      const target = path.join(root, part);
      fs.mkdirSync(target, { recursive: true });
      if (fs.lstatSync(target).isSymbolicLink()) throw new Error('DATABASE_RESOURCE_PATH_INVALID');
    }
    for (const name of fs.readdirSync(source)) if (/^[A-Za-z0-9_.-]+\.sql$/.test(name)) {
      try { fs.copyFileSync(path.join(source, name), path.join(destination, name), fs.constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
  }
}
module.exports = { materializeAsset, ensureDatabaseLayout };
