const fs = require('node:fs');
const path = require('node:path');

function versionFromReleaseTag(tag) {
  const value = String(tag || '');
  const beta = value.match(/^beta[-_]?(0|[1-9]\d*)$/);
  if (beta) return `beta.${beta[1]}`;
  const official = value.match(/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-release)?$/);
  if (!official) throw new Error('RELEASE_TAG_INVALID');
  return `${official[1]}.${official[2]}.${official[3]}`;
}

function syncReleaseVersion(tag, projectRoot = path.join(__dirname, '..')) {
  const version = versionFromReleaseTag(tag);
  const packagePath = path.join(projectRoot, 'package.json');
  const lockPath = path.join(projectRoot, 'package-lock.json');
  const systemVersionPath = path.join(projectRoot, 'version.json');
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const packageLock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  if (!packageLock.packages || !packageLock.packages['']) throw new Error('PACKAGE_LOCK_INVALID');

  const beta = String(tag || '').match(/^beta[-_]?(0|[1-9]\d*)$/);
  const resolvedVersion = beta
    ? packageJson.version.replace(/-[^+]*?$/, '')
    : version;
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(resolvedVersion))
    throw new Error('RELEASE_TAG_INVALID');
  packageJson.version = resolvedVersion;
  packageLock.version = resolvedVersion;
  packageLock.packages[''].version = resolvedVersion;
  fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
  fs.writeFileSync(lockPath, `${JSON.stringify(packageLock, null, 2)}\n`);
  fs.writeFileSync(systemVersionPath, `${JSON.stringify({ version: resolvedVersion }, null, 2)}\n`);
  return resolvedVersion;
}

if (require.main === module) {
  try {
    const version = syncReleaseVersion(process.argv[2]);
    console.log(`Runtime version synchronized to ${version}.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { syncReleaseVersion, versionFromReleaseTag };
