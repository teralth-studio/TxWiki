const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { syncReleaseVersion, versionFromReleaseTag } = require('../../scripts/sync-release-version');

test('release tag version is synchronized into both npm manifests', () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'txwiki-release-version-'));
  try {
    fs.writeFileSync(path.join(projectRoot, 'package.json'), JSON.stringify({ name: 'txwiki', version: '1.2.0' }));
    fs.writeFileSync(path.join(projectRoot, 'package-lock.json'), JSON.stringify({
      name: 'txwiki', version: '1.2.0', packages: { '': { name: 'txwiki', version: '1.2.0' } },
    }));

    assert.equal(syncReleaseVersion('v1.7.8', projectRoot), '1.7.8');
    const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
    const packageLock = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package-lock.json'), 'utf8'));
    const runtime = JSON.parse(fs.readFileSync(path.join(projectRoot, 'version.json'), 'utf8'));
    assert.equal(packageJson.version, '1.7.8');
    assert.equal(packageLock.version, '1.7.8');
    assert.equal(packageLock.packages[''].version, '1.7.8');
    assert.equal(runtime.version, '1.7.8');
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});

test('release version parser rejects malformed tags', () => {
  assert.equal(versionFromReleaseTag('1.6.5'), '1.6.5');
  for (const tag of ['v01.7.8', 'latest', 'v1.7', 'beta-latest'])
    assert.throws(() => versionFromReleaseTag(tag), /RELEASE_TAG_INVALID/);
});

test('release version parser accepts beta and official tag formats', () => {
  for (const tag of ['beta1.0.0', 'beta-1.0.0', 'beta_1.0.0'])
    assert.equal(versionFromReleaseTag(tag), '1.0.0');
  for (const tag of ['v1.0.0', '1.0.0', 'v1.0.0-release', '1.0.0-release'])
    assert.equal(versionFromReleaseTag(tag), '1.0.0');
});

test('release workflow synchronizes tag version before packaging dependencies', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));
  const syncStep = publishJob.indexOf('node scripts/sync-release-version.js "$RELEASE_TAG"');
  const installStep = publishJob.indexOf('run: npm ci');
  const packageStep = publishJob.indexOf('node scripts/create-release-package.js "$version" "$RELEASE_TAG"');
  assert.ok(syncStep >= 0 && syncStep < installStep, 'version sync must run before npm ci');
  assert.ok(installStep >= 0 && installStep < packageStep, 'dependencies must install before package creation');
});

test('release workflow only publishes the current main commit and does not overwrite release assets', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const currentMainChecks = workflow.match(/must point to the current HEAD of main/g) || [];
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

  assert.equal(currentMainChecks.length, 2, 'both release validation phases must reject historical main commits');
  assert.match(publishJob, /gh release create "\$RELEASE_TAG"/);
  assert.match(publishJob, /artifact_name="beta-\$\{version\}\.zip"/);
  assert.match(publishJob, /artifact_name="\$\{RELEASE_VERSION\}-release\.zip"/);
  assert.doesNotMatch(publishJob, /gh release upload .*--clobber/);
});

test('beta tags publish prereleases and desktop Chromium, Firefox, and WebKit CI use ten workers', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const playwright = fs.readFileSync(path.join(__dirname, '..', '..', 'playwright.config.js'), 'utf8');
  const keyValidation = workflow.slice(workflow.indexOf('\n  release_environment:'), workflow.indexOf('\n  unit_tests:'));
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

  assert.match(workflow, /- 'beta\*\*'/);
  assert.match(workflow, /\^beta\[-_\]\?/);
  assert.match(keyValidation, /needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(publishJob, /needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(publishJob, /--prerelease/);
  assert.match(playwright, /name: 'chromium',[\s\S]*?workers: process\.env\.CI \? 10 : undefined/);
  assert.match(playwright, /name: 'firefox',[\s\S]*?workers: process\.env\.CI \? 10 : undefined/);
  assert.match(playwright, /name: 'webkit',[\s\S]*?workers: process\.env\.CI \? 10 : undefined/);
  assert.doesNotMatch(playwright, /name: 'mobile-webkit',[\s\S]*?workers:/);
});
