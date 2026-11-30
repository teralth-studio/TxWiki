'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createUpdatePackage } = require('./create-update-package');
const { safeFilePath, safeInstallationPath } = require('./site-updater');

const root = path.resolve(__dirname, '..');
const includedRootFiles = new Set([
  '.env.example',
  '.gitignore',
  'themes/README.md',
  'themes/default.zip',
  'version.json',
  'PTERODACTYL-INSTALL.txt',
  'launcher.js',
  'package-lock.json',
  'package.json',
  'pterodactyl-start.js',
  'playwright.config.js',
  'schema.sql',
  'schema.sqlite.sql',
  'server.js',
]);
const includedDirectories = ['.github', 'emails', 'languages', 'public', 'scripts', 'tests'];
const buildOnlyEsmFiles = new Set([
  'scripts/assets/editor-diagram-entry.js',
  'scripts/assets/editor-format-entry.js',
  'scripts/assets/editor-math-entry.js',
  'scripts/assets/editor-source-entry.js',
  'scripts/assets/optional-elk-entry.js',
  'scripts/assets/react-toastify-entry.js',
]);
const excludedNames = new Set([
  '.git',
  'backup',
  'data',
  'images',
  'node_modules',
  'releases',
  'update_zips',
  'updates_zip',
  'work',
]);

async function collectReleaseMigrations(projectRoot = root) {
  const directory = path.join(projectRoot, 'migrations');
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  // These reference bundles predate the one-statement-per-file contract. Their
  // executable equivalents are the individually named migrations beside them.
  const referenceBundles = new Set(['20261127-admin-dashboard.sql', '20261127-profile-connections.sql']);
  const names = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
  const replacements = {
    '20261127-admin-dashboard.sql': ['20261127-dashboard-visitors.sql', '20261127-dashboard-stats.sql'],
    '20261127-profile-connections.sql': ['20261127-profile-users.sql', '20261127-profile-oauth-connections.sql', '20261127-profile-oauth-identities.sql', '20261127-profile-email-changes.sql'],
  };
  for (const [bundle, required] of Object.entries(replacements))
    if (names.has(bundle) && required.some(name => !names.has(name)))
      throw new Error(`Release migration bundle ${bundle} is missing its single-statement replacements.`);
  return entries.filter(entry => entry.name.endsWith('.sql') && !referenceBundles.has(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map(entry => {
      if (!entry.isFile() || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}\.sql$/.test(entry.name))
        throw new Error(`Invalid release migration: ${entry.name}`);
      return {
        id: entry.name === '20261123-background-job-history.sql'
          ? 'background-job-history-2026-11-23'
          : entry.name.slice(0, -4),
        path: entry.name,
        source: `migrations/${entry.name}`,
      };
    });
}

async function collectInstallationFiles(projectRoot = root) {
  const files = [];
  const addTree = async relativeDirectory => {
    const absoluteDirectory = path.join(projectRoot, ...relativeDirectory.split('/'));
    let entries;
    try {
      entries = await fs.promises.readdir(absoluteDirectory, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativePath = `${relativeDirectory}/${entry.name}`;
      if (relativePath === '.github/modernize') continue;
      if (
        (excludedNames.has(entry.name) && relativePath !== 'scripts/backup') ||
        /^\.env(?:$|[.-])/.test(entry.name)
      )
        continue;
      const absolutePath = path.join(absoluteDirectory, entry.name);
      const stat = await fs.promises.lstat(absolutePath);
      if (stat.isSymbolicLink())
        throw new Error(`Symbolic links are not allowed in release files: ${relativePath}`);
      if (stat.isDirectory()) await addTree(relativePath);
      else if (
        stat.isFile() &&
        safeInstallationPath(relativePath) &&
        !buildOnlyEsmFiles.has(relativePath)
      )
        files.push(relativePath);
    }
  };

  for (const name of [...includedRootFiles].sort()) {
    try {
      const stat = await fs.promises.lstat(path.join(projectRoot, name));
      if (stat.isSymbolicLink() || !stat.isFile())
        throw new Error(`Not a regular release file: ${name}`);
      files.push(name);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  for (const directory of includedDirectories) await addTree(directory);
  return files.sort((left, right) => left.localeCompare(right));
}

async function createReleasePackage({
  version,
  id,
  projectRoot = root,
  destinationDirectory,
  signingKeyPath,
  trustedPublicKey,
}) {
  const installationFiles = await collectInstallationFiles(projectRoot);
  // Keep the first hop readable by 2.0.1/2.0.2. New verifiers merge the complete
  // signed runtime inventory from installation; do not drop those assets there.
  const legacyPublic = /^public\/(?:(?:app|admin-updates|installer|maintenance|oauth-complete|profile-ui|error-screen)\.js|(?:styles|installer|maintenance|errors|buttons)\.css|(?:index|installer|maintenance)\.html|errors\/(?:[45]\d{2}\.html|README\.txt))$/;
  const files = installationFiles.filter(
    file =>
      safeFilePath(file) &&
      (!file.startsWith('public/') || legacyPublic.test(file)) &&
      // 2.0.1 rejects schema.sql in update manifests. Fresh installations still
      // receive it; existing sites upgrade through signed migrations and the
      // independent runtime schema-repair helpers shipped below scripts/.
      file !== 'schema.sql' &&
      file !== 'themes/README.md' &&
      file !== 'themes/default.zip' &&
      !file.endsWith('.test.js'),
  );
  if (!files.length) throw new Error('No update-compatible application files were found.');
  return createUpdatePackage({
    id,
    version,
    files,
    migrations: await collectReleaseMigrations(projectRoot),
    installationFiles,
    projectRoot,
    ...(destinationDirectory ? { destinationDirectory } : {}),
    ...(signingKeyPath ? { signingKeyPath } : {}),
    ...(trustedPublicKey ? { trustedPublicKey } : {}),
  });
}

async function main() {
  const [version, id] = process.argv.slice(2);
  if (!version || !id)
    throw new Error('Usage: node scripts/create-release-package.js <version> <id>');
  const packagePath = await createReleasePackage({ version, id });
  console.log(`Signed install/update package created: ${path.relative(root, packagePath)}`);
}

if (require.main === module)
  main().catch(error => {
    console.error(`Release package creation failed: ${error.message}`);
    process.exitCode = 1;
  });

module.exports = { collectInstallationFiles, collectReleaseMigrations, createReleasePackage };
