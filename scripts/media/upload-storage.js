'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const sections = new Set(['avatars', 'banners', 'site-identity', 'wiki-posts', 'categories', 'docs-spaces']);
const mediaName = /^(?:[A-Za-z0-9_-]{16,96}\.(?:png|jpg|gif|webp)|[a-f0-9-]{36}\.(?:png|jpg|gif|webp)|avatar_[1-9]\d{0,14}\.png|banner_[1-9]\d{0,14}\.png|site-(?:logo(?:-light|-dark)?|favicon|seo_image)(?:_[a-f0-9]{12})?\.png|(?:category|space)-[a-z0-9][a-z0-9_-]{0,120}\.png)$/;
function sectionFor(filename) {
  if (!mediaName.test(filename || '')) throw new Error('UPLOAD_FILENAME_INVALID');
  if (/^avatar_\d+\.png$/.test(filename)) return 'avatars';
  if (/^banner_\d+\.png$/.test(filename)) return 'banners';
  if (filename.startsWith('site-')) return 'site-identity';
  if (filename.startsWith('category-')) return 'categories';
  if (filename.startsWith('space-')) return 'docs-spaces';
  return 'wiki-posts';
}
async function ensureDirectory(directory) {
  const absolute = path.resolve(directory);
  const parent = path.dirname(absolute);
  if (parent !== absolute) {
    try {
      const stat = await fs.lstat(parent);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('UPLOAD_DIRECTORY_INVALID');
    } catch (error) { if (error.code !== 'ENOENT') throw error; await ensureDirectory(parent); }
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o750 });
  const stat = await fs.lstat(absolute);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('UPLOAD_DIRECTORY_INVALID');
  if (path.relative(absolute, await fs.realpath(absolute))) throw new Error('UPLOAD_DIRECTORY_INVALID');
  return absolute;
}
async function ensureUploads(root) {
  for (const section of sections) await ensureDirectory(path.join(root, 'uploads', section));
}
async function writeImage(directory, filename, content, { replace = false } = {}) {
  if (!mediaName.test(filename)) throw new Error('UPLOAD_FILENAME_INVALID');
  await ensureDirectory(directory);
  const target = path.join(directory, filename);
  if (!replace) { await fs.writeFile(target, content, { flag: 'wx', mode: 0o640 }); return target; }
  try {
    const stat = await fs.lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('UPLOAD_FILE_INVALID');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temporary = path.join(directory, '.upload-' + crypto.randomUUID() + '.tmp');
  try { await fs.writeFile(temporary, content, { flag: 'wx', mode: 0o640 }); await fs.rename(temporary, target); }
  finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  return target;
}
async function writeWikiImage(root, content) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const filename = crypto.randomBytes(24 + attempt).toString('base64url').replace(/[-_]/g, '') + '.png';
    try { await writeImage(path.join(root, 'uploads/wiki-posts'), filename, content); return filename; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  throw new Error('UPLOAD_NAME_EXHAUSTED');
}
async function resolveImage(root, filename, dataDirectory) {
  const section = sectionFor(filename);
  const candidates = [path.join(root, 'uploads', section, filename)];
  if (section === 'wiki-posts') {
    candidates.push(path.join(root, 'images', filename));
    if (dataDirectory) candidates.push(path.join(dataDirectory, 'uploads', filename));
  }
  for (const candidate of candidates) {
    try {
      const stat = await fs.lstat(candidate);
      if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('UPLOAD_FILE_INVALID');
      const directory = await fs.realpath(path.dirname(candidate));
      if (directory !== path.resolve(path.dirname(candidate))) throw new Error('UPLOAD_DIRECTORY_INVALID');
      return candidate;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw Object.assign(new Error('Image not found.'), { status: 404, code: 'ENOENT' });
}
async function migrateLegacyUploads(root, dataDirectory) {
  await ensureUploads(root);
  for (const directory of [path.join(root, 'images'), dataDirectory && path.join(dataDirectory, 'uploads')].filter(Boolean)) {
    let entries;
    try {
      const stat = await fs.lstat(directory);
      if (stat.isSymbolicLink() || !stat.isDirectory() || path.relative(directory, await fs.realpath(directory))) throw new Error('UPLOAD_DIRECTORY_INVALID');
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    for (const entry of entries) {
      if (!mediaName.test(entry.name)) continue;
      if (!entry.isFile() || entry.isSymbolicLink()) throw new Error('UPLOAD_FILE_INVALID');
      const source = path.join(directory, entry.name);
      const destination = path.join(root, 'uploads', sectionFor(entry.name), entry.name);
      try { await fs.copyFile(source, destination, require('node:fs').constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const digest = async file => crypto.createHash('sha256').update((await require('../safe-file').readRegularFileNoFollow(file)).content).digest('hex');
      if (await digest(source) !== await digest(destination)) throw new Error('UPLOAD_MIGRATION_CONFLICT');
      await fs.unlink(source);
    }
    if (!(await fs.readdir(directory)).length) await fs.rmdir(directory);
  }
}
module.exports = { ensureUploads, ensureDirectory, mediaName, sectionFor, writeImage, writeWikiImage, resolveImage, migrateLegacyUploads };
