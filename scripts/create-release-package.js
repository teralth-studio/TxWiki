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
  'custom/templates/templates_default.zip',
  'version.json',
  'PTERODACTYL-INSTALL.txt',
  'launcher.js',
  'package-lock.json',
  'package.json',
  'pterodactyl-start.js',
  'playwright.config.js',
  'schema.sql',
  'schema.sqlite.sql',
  'databases/schemas/schema.sql',
  'databases/schemas/schema.sqlite.sql',
  'server.js',
]);
// Test sources stay in the repository; production archives contain runtime and
// editable template sources, keeping legacy signed-manifest limits intact.
const includedDirectories = ['.github', 'emails', 'languages', 'public', 'scripts', 'databases', 'installer', 'custom/templates/default', 'custom/panel_templates/default'];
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
  const sourceDirectory = fs.existsSync(path.join(projectRoot, 'databases', 'migrations'))
    ? 'databases/migrations' : 'migrations';
  const directory = path.join(projectRoot, sourceDirectory);
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  // These reference bundles predate the one-statement-per-file contract. Their
  // executable equivalents are the individually named migrations beside them.
  const referenceBundles = new Set([
    '0002_dashboard_reference_bundle.sql',
    '0005_profile_connections_reference_bundle.sql',
  ]);
  const names = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
  const replacements = {
    '0002_dashboard_reference_bundle.sql': [
      '0004_create_dashboard_visitors.sql',
      '0003_create_dashboard_stats.sql',
    ],
    '0005_profile_connections_reference_bundle.sql': [
      '0009_create_user_profiles.sql',
      '0007_create_oauth_connections.sql',
      '0008_create_oauth_identities.sql',
      '0006_create_profile_email_changes.sql',
    ],
  };
  for (const [bundle, required] of Object.entries(replacements))
    if (names.has(bundle) && required.some(name => !names.has(name)))
      throw new Error(`Release migration bundle ${bundle} is missing its single-statement replacements.`);
  const legacyMigrationIds = new Map([
    ['0001_create_background_job_history.sql', 'background-job-history-2026-11-23'],
    ['0003_create_dashboard_stats.sql', '20261127-dashboard-stats'],
    ['0004_create_dashboard_visitors.sql', '20261127-dashboard-visitors'],
    ['0006_create_profile_email_changes.sql', '20261127-profile-email-changes'],
    ['0007_create_oauth_connections.sql', '20261127-profile-oauth-connections'],
    ['0008_create_oauth_identities.sql', '20261127-profile-oauth-identities'],
    ['0009_create_user_profiles.sql', '20261127-profile-users'],
    ['0010_add_page_publication_status.sql', '20261127-publication-1'],
    ['0011_add_page_wip_flag.sql', '20261127-publication-2'],
    ['0012_add_page_tags.sql', '20261127-publication-3'],
    ['0013_add_revision_publication_status.sql', '20261127-publication-4'],
    ['0014_add_revision_wip_flag.sql', '20261127-publication-5'],
    ['0015_add_revision_tags.sql', '20261127-publication-6'],
    ['0016_add_space_localized_titles.sql', '20261127-space-titles'],
    ['0017_create_page_attachments.sql', '20261129-editor-attachments'],
    ['0018_create_user_passkeys.sql', '20261202-passkeys-1'],
    ['0019_create_passkey_challenges.sql', '20261202-passkeys-2'],
    ['0020_track_profile_username_changes.sql', '20261202-profile-username-changes'],
    ['0021_create_public_profiles.sql', '20261202-public-profiles-1'],
    ['0022_create_profile_follows.sql', '20261202-public-profiles-2'],
    ['0023_create_profile_feed.sql', '20261202-public-profiles-3'],
    ['0024_create_profile_activity.sql', '20261202-public-profiles-4'],
    ['0025_create_profile_images.sql', '20261202-public-profiles-5'],
  ]);
  return entries.filter(entry => entry.name.endsWith('.sql') && !referenceBundles.has(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map(entry => {
      if (!entry.isFile() || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}\.sql$/.test(entry.name))
        throw new Error(`Invalid release migration: ${entry.name}`);
      return {
        id: legacyMigrationIds.get(entry.name) || entry.name.slice(0, -4),
        path: entry.name,
        source: `${sourceDirectory}/${entry.name}`,
      };
    });
}

async function collectInstallationFiles(projectRoot = root) {
  const files = [];
  const hasInternalEmailDefaults = fs.existsSync(path.join(projectRoot, 'scripts', 'default-emails'));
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
      if (relativePath === 'scripts/default-theme/runtime' || relativePath === 'scripts/wiki-client') continue;
      // React authoring files remain in GitHub. The production ZIP carries the
      // complete compiled frontend and the editable HTML/CSS theme archive.
      if (relativeDirectory === 'custom/templates/default' && entry.name !== 'build') continue;
      if (relativeDirectory === 'custom/panel_templates/default' && entry.name !== 'public') continue;
      if (relativePath === 'installer/scripts/src' || relativePath === 'installer/css/source.css' ||
          relativePath.startsWith('installer/steps/') && /\.tsx?$/.test(entry.name)) continue;
      // Older updaters also consume the installation inventory. Shipping only
      // internal defaults prevents them from overwriting operator mail files.
      if (hasInternalEmailDefaults && relativePath.startsWith('emails/')) continue;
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
  return [...new Set(files)].sort((left, right) => left.localeCompare(right));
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
  // Large theme runtimes live once in the signed installation inventory.
  // The current verifier merges them into the update transaction after hashing.
  const legacyPublic = /^public\/(?:(?:app|admin-updates|installer|maintenance|oauth-complete|error-screen)\.js|(?:styles|installer|maintenance|errors|buttons)\.css|(?:index|installer|maintenance)\.html|errors\/(?:[45]\d{2}\.html|README\.txt)|assets\/fonts\/(?:dm-sans-latin-wght-normal|manrope-latin-wght-normal)\.woff2|assets\/fonts\/LICENSE-(?:DM-Sans|Manrope)|public\/(?:shared\/(?:public-ui|migration-ui)\.css|view\/view\.css|profile\/(?:profile\.css|public-profile\.js)|user_settings\/(?:user-settings\.css|profile-ui\.js)))$/;
  const files = installationFiles.filter(
    file =>
      safeFilePath(file) &&
      !file.startsWith('custom/') && !file.startsWith('installer/') &&
      !file.startsWith('databases/') && !file.startsWith('scripts/default-theme/runtime/') && !file.startsWith('scripts/wiki-assets/') &&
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
