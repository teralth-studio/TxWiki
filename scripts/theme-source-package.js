'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const yazl = require('yazl');
const { parseDocument, DomUtils } = require('htmlparser2');
const { readRegularFileNoFollow } = require('./safe-file');

const ARCHIVE_NAME = 'templates_default.zip';
const MAX_SOURCE_FILE_BYTES = 5 * 1024 * 1024;
const ARCHIVE_README = `Teralth Wiki — Default page source

This editable Default theme template contains its settings and stylesheet at the
archive root, plus copies of the public page shell and stylesheet under source/.
It intentionally excludes
server code, secrets, dependencies, and executable JavaScript.

Files:
- settings.json: theme identity and settings displayed in the Themes panel.
- theme.css: scoped stylesheet used by the theme.
- source/public/index.html: public page shell reference for theme authors.
- source/public/styles.css: complete Lovable theme stylesheet reference.

Edit settings.json and theme.css, give the theme a name other than Default, and
upload this ZIP in the Themes panel. The source/public files are retained as editable reference files;
the application continues to render its own public shell and does not execute
or serve uploaded HTML. Do not add scripts, secrets, or external asset URLs.
`;

function prepareThemeReferenceHtml(source) {
  const document = parseDocument(source);
  const executableReferences = DomUtils.findAll(node => {
    if (node.name === 'script') return true;
    if (node.name !== 'link') return false;
    const rel = node.attribs?.rel || '';
    return rel.toLowerCase().split(/\s+/).includes('modulepreload');
  }, document.children);
  for (const node of executableReferences) DomUtils.removeElement(node);

  const stylesheetLinks = DomUtils.findAll(node => node.name === 'link', document.children);
  for (const node of stylesheetLinks) {
    const href = node.attribs?.href || '';
    if (href.startsWith('/wiki-assets/') && href.endsWith('.css')) node.attribs.href = 'styles.css';
  }
  return DomUtils.getOuterHTML(document);
}

async function readProjectFile(projectRoot, relativePath) {
  const absolutePath = relativePath.startsWith('public/')
    ? require('./project-layout').publicFile(relativePath.slice(7), { projectRoot })
    : path.resolve(projectRoot, ...relativePath.split('/'));
  const relative = path.relative(projectRoot, absolutePath);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('THEME_SOURCE_PATH_INVALID');
  let current = projectRoot;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    const stat = await fs.promises.lstat(current);
    if (stat.isSymbolicLink()) throw new Error('THEME_SOURCE_SYMLINK_NOT_ALLOWED');
  }
  const { content } = await readRegularFileNoFollow(absolutePath);
  if (content.length > MAX_SOURCE_FILE_BYTES) throw new Error('THEME_SOURCE_FILE_TOO_LARGE');
  return content;
}

async function writeThemeSourceArchive(projectRoot = path.resolve(__dirname, '..'), destination) {
  const root = await fs.promises.realpath(projectRoot);
  const outputDirectory = destination
    ? path.resolve(path.dirname(destination))
    : path.join(root, 'custom', 'templates');
  await fs.promises.mkdir(outputDirectory, { recursive: true, mode: 0o750 });
  const themesStat = await fs.promises.lstat(outputDirectory);
  if (themesStat.isSymbolicLink() || !themesStat.isDirectory()) throw new Error('THEME_SOURCE_ROOT_INVALID');
  const realOutputDirectory = await fs.promises.realpath(outputDirectory);
  if (destination && path.basename(path.resolve(destination)) !== ARCHIVE_NAME)
    throw new Error('THEME_SOURCE_PATH_INVALID');
  const resolvedTarget = path.join(realOutputDirectory, ARCHIVE_NAME);
  const archive = new yazl.ZipFile();
  const files = await fs.promises.readdir(path.join(root, 'custom/templates/default/build/wiki-assets'));
  const styles = files.filter(name => /^[A-Za-z0-9_.-]+\.css$/.test(name)).sort();
  const sources = [
    ['scripts/default-theme/settings.json', 'settings.json'],
    ['scripts/default-theme/theme.css', 'theme.css'],
    ['public/index.html', 'source/public/index.html'],
  ];
  try {
    for (const [source, archivePath] of sources) {
      let content = await readProjectFile(root, source);
      if (archivePath.endsWith('/index.html')) {
        content = Buffer.from(prepareThemeReferenceHtml(content.toString('utf8')));
      }
      archive.addBuffer(content, archivePath, { mode: 0o600, compress: true });
    }
    const stylesheet = await Promise.all(styles.map(name => readProjectFile(root, 'custom/templates/default/build/wiki-assets/' + name)));
    archive.addBuffer(Buffer.from(stylesheet.map(content => content.toString('utf8')).join('\n')), 'source/public/styles.css', { mode: 0o600, compress: true });
    archive.addBuffer(Buffer.from(ARCHIVE_README, 'utf8'), 'README.txt', { mode: 0o600, compress: true });
    archive.end();
    const temporary = `${resolvedTarget}.partial-${crypto.randomUUID()}`;
    try {
      await pipeline(archive.outputStream, fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
      await fs.promises.rename(temporary, resolvedTarget);
    } catch (error) {
      await fs.promises.rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
    return resolvedTarget;
  } catch (error) {
    archive.end();
    throw error;
  }
}

async function ensureThemeSourceArchive(themesDirectory) {
  const rootStat = await fs.promises.lstat(themesDirectory);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('THEME_SOURCE_ROOT_INVALID');
  const root = await fs.promises.realpath(themesDirectory);
  const target = path.join(root, ARCHIVE_NAME);
  try {
    const stat = await fs.promises.lstat(target);
    if (stat.isFile() && !stat.isSymbolicLink()) return target;
    throw new Error('THEME_SOURCE_ARCHIVE_INVALID');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return writeThemeSourceArchive(path.resolve(__dirname, '..'), target);
}

module.exports = { ARCHIVE_NAME, ensureThemeSourceArchive, prepareThemeReferenceHtml, writeThemeSourceArchive };

if (require.main === module) {
  writeThemeSourceArchive()
    .then((archivePath) => console.log(`Editable theme source created: ${path.relative(process.cwd(), archivePath)}`))
    .catch((error) => {
      console.error('Editable theme source creation failed:', error.code || 'THEME_SOURCE_BUILD_FAILED');
      process.exitCode = 1;
    });
}
