const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const allowedFormats = new Set(['png', 'jpeg', 'gif', 'webp']);

async function saveInstallerImages(images, dataDir, projectRoot = path.resolve(dataDir)) {
  const saved = [];
  const result = {};
  const previous = new Map();
  const rollback = async () => {
    for (const file of saved) await (previous.get(file)
      ? require('./upload-storage').writeImage(path.dirname(file), path.basename(file), previous.get(file), { replace: true })
      : fs.unlink(file)).catch((cleanupError) => {
      console.error('[Teralth Wiki] Installer image cleanup failed:', cleanupError.code || cleanupError.name);
    });
  };
  try {
    for (const kind of ['logo', 'favicon']) {
      const value = images[kind];
      if (!value) continue;
      const match = typeof value === 'string' &&
        /^data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
      if (!match || match[1].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4)
        throw Object.assign(new Error('Invalid image or image exceeds 2 MB.'), { code: 'SETUP_IMAGE_INVALID' });
      const input = Buffer.from(match[1], 'base64');
      if (!input.length || input.length > MAX_IMAGE_BYTES || input.toString('base64') !== match[1])
        throw Object.assign(new Error('Invalid image or image exceeds 2 MB.'), { code: 'SETUP_IMAGE_INVALID' });
      let output;
      try {
        const image = sharp(input, { animated: true, limitInputPixels: 16_000_000 });
        const metadata = await image.metadata();
        if (!allowedFormats.has(metadata.format)) throw new Error('Unsupported image format');
        output = await image.rotate().resize({
          width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true,
        }).png().toBuffer();
      } catch {
        throw Object.assign(new Error('Invalid or unsupported image.'), { code: 'SETUP_IMAGE_INVALID' });
      }
      const directory = path.resolve(projectRoot, 'uploads', 'site-identity');
      await require('./upload-storage').ensureDirectory(directory);
      const filename = `site-${kind}.png`;
      const file = path.join(directory, filename);
      try { previous.set(file, (await require('../safe-file').readRegularFileNoFollow(file)).content); }
      catch (error) { if (error.code !== 'ENOENT') throw error; previous.set(file, null); }
      await require('./upload-storage').writeImage(directory, filename, output, { replace: true });
      saved.push(file);
      result[kind] = `/media/${filename}`;
    }
    return { result, saved, rollback };
  } catch (error) {
    await rollback();
    throw error;
  }
}

module.exports = { MAX_IMAGE_BYTES, saveInstallerImages };
