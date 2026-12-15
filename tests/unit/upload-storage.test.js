'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const storage = require('../../scripts/media/upload-storage');

async function fixture(run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'txwiki-upload-layout-'));
  try { await run(root); }
  finally {
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('txwiki-upload-layout-'));
    await fs.rm(root, { recursive: true, force: true });
  }
}
test('uploads preserve original files on collisions and replace stable image names atomically', async () => {
  await fixture(async root => {
    await storage.ensureUploads(root);
    const directory = path.join(root, 'uploads/avatars');
    await storage.writeImage(directory, 'avatar_1.png', Buffer.from('first'));
    await assert.rejects(storage.writeImage(directory, 'avatar_1.png', Buffer.from('collision')), { code: 'EEXIST' });
    assert.equal(await fs.readFile(path.join(directory, 'avatar_1.png'), 'utf8'), 'first');
    await storage.writeImage(directory, 'avatar_1.png', Buffer.from('replacement'), { replace: true });
    assert.deepEqual(await fs.readdir(directory), ['avatar_1.png']);
    assert.equal(await fs.readFile(path.join(directory, 'avatar_1.png'), 'utf8'), 'replacement');
    const names = await Promise.all(Array.from({ length: 20 }, () => storage.writeWikiImage(root, Buffer.from('content'))));
    assert.equal(new Set(names).size, 20);
    for (const name of names) assert.match(name, /^[A-Za-z0-9]{25,96}\.png$/);
    await assert.rejects(storage.resolveImage(root, '../.env'));
    await assert.rejects(storage.writeImage(directory, '../avatar_2.png', Buffer.from('bad')));
  });
});
test('legacy image migration keeps URL filenames and refuses conflicting destination bytes', async () => {
  await fixture(async root => {
    await fs.mkdir(path.join(root, 'images'));
    const filename = 'abcdefghijklmnop.png';
    await fs.writeFile(path.join(root, 'images', filename), 'original');
    await storage.ensureUploads(root);
    await fs.writeFile(path.join(root, 'uploads/wiki-posts', filename), 'different');
    await assert.rejects(storage.migrateLegacyUploads(root), /UPLOAD_MIGRATION_CONFLICT/);
    assert.equal(await fs.readFile(path.join(root, 'images', filename), 'utf8'), 'original');
    await fs.unlink(path.join(root, 'uploads/wiki-posts', filename));
    await storage.migrateLegacyUploads(root);
    assert.equal(await fs.readFile(await storage.resolveImage(root, filename), 'utf8'), 'original');
    await assert.rejects(fs.access(path.join(root, 'images', filename)), { code: 'ENOENT' });
  });
});
test('missing mail defaults are restored without overwriting operator templates', async () => {
  await fixture(async root => {
    const defaults = path.join(root, 'scripts/default-emails');
    await fs.mkdir(defaults, { recursive: true });
    await fs.mkdir(path.join(root, 'emails'));
    await fs.writeFile(path.join(defaults, 'register.html'), 'new default');
    await fs.writeFile(path.join(defaults, 'password_reset.html'), 'reset default');
    await fs.writeFile(path.join(root, 'emails/register.html'), 'operator copy');
    const { ensureEmailTemplates } = require('../../scripts/email-defaults');
    ensureEmailTemplates(root); ensureEmailTemplates(root);
    assert.equal(await fs.readFile(path.join(root, 'emails/register.html'), 'utf8'), 'operator copy');
    assert.equal(await fs.readFile(path.join(root, 'emails/password_reset.html'), 'utf8'), 'reset default');
  });
});
test('default asset resolution falls back internally without exposing arbitrary paths', async () => {
  await fixture(async root => {
    const { publicFile } = require('../../scripts/project-layout');
    const module = 'wiki-build/wiki-assets/index-testHash.js';
    const primary = publicFile(module, { projectRoot: root, output: true });
    const relative = path.relative(root, primary).split(path.sep).join('/');
    const internal = path.join(root, 'scripts/default-theme/runtime', relative);
    const bytes = Buffer.from('internal');
    const crypto = require('node:crypto'), zlib = require('node:zlib');
    const bundle = { [relative]: { sha256: crypto.createHash('sha256').update(bytes).digest('hex'), gzip: zlib.gzipSync(bytes).toString('base64') } };
    await fs.mkdir(path.join(root, 'scripts/default-theme'), { recursive: true });
    await fs.writeFile(path.join(root, 'scripts/default-theme/bundle.js'), 'module.exports=' + JSON.stringify(bundle));
    assert.equal(publicFile(module, { projectRoot: root }), internal);
    await fs.mkdir(path.dirname(primary), { recursive: true });
    await fs.writeFile(primary, 'custom');
    assert.equal(publicFile(module, { projectRoot: root }), primary);
    assert.throws(() => publicFile('app.js', { projectRoot: root }), /PUBLIC_ASSET_PATH_INVALID/);
    assert.throws(() => publicFile('../.env', { projectRoot: root }), /PUBLIC_ASSET_PATH_INVALID/);
  });
});

test('bundled fallback verifies existing cache bytes and refuses redirected directories', async () => {
  await fixture(async root => {
    const crypto = require('node:crypto'), zlib = require('node:zlib');
    const relative = 'custom/templates/default/js/app.js', content = Buffer.from('trusted fixture');
    const bundle = { [relative]: { sha256: crypto.createHash('sha256').update(content).digest('hex'), gzip: zlib.gzipSync(content).toString('base64') } };
    await fs.mkdir(path.join(root,'scripts/default-theme'),{recursive:true});
    await fs.writeFile(path.join(root,'scripts/default-theme/bundle.js'),'module.exports='+JSON.stringify(bundle));
    const { materializeAsset } = require('../../scripts/layout-fallback');
    const target = materializeAsset(root, relative);
    assert.equal(await fs.readFile(target,'utf8'),'trusted fixture');
    await fs.writeFile(target,'damaged cache');
    assert.equal(await fs.readFile(materializeAsset(root, relative),'utf8'),'trusted fixture');
    const directory = path.dirname(target), redirected = path.join(root,'redirected-cache');
    await fs.rename(directory,redirected);
    await fs.symlink(redirected,directory,process.platform==='win32'?'junction':'dir');
    assert.throws(()=>materializeAsset(root,relative),/DEFAULT_RESOURCE_DIRECTORY_INVALID/);
    await fs.unlink(directory);
  });
});
