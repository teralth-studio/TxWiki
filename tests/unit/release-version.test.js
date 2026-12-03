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

    assert.equal(syncReleaseVersion('beta-7', projectRoot), '1.2.0');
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
  for (const tag of ['v01.7.8', 'latest', 'v1.7', 'beta-latest', 'beta-1.8.0'])
    assert.throws(() => versionFromReleaseTag(tag), /RELEASE_TAG_INVALID/);
});

test('release version parser accepts beta and official tag formats', () => {
  for (const tag of ['beta12', 'beta-12', 'beta_12'])
    assert.equal(versionFromReleaseTag(tag), 'beta.12');
  assert.throws(() => versionFromReleaseTag('beta-01'), /RELEASE_TAG_INVALID/);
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

test('beta and normal releases publish for the current main commit without overwriting assets', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const currentMainChecks = workflow.match(/must point to the current HEAD of main/g) || [];
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

  assert.equal(currentMainChecks.length, 2, 'both release validation phases must reject historical main commits');
  assert.match(publishJob, /gh release create "\$RELEASE_TAG"/);
  assert.match(publishJob, /artifact_name="beta-\$\{beta_counter\}\.zip"/);
  assert.match(publishJob, /artifact_name="beta-\$\{RELEASE_VERSION\}\.zip"/);
  assert.match(publishJob, /artifact_name="\$\{version\}-release\.zip"/);
  assert.doesNotMatch(publishJob, /gh release upload .*--clobber/);
});

test('beta and normal tags publish releases and Playwright CI shards Firefox and WebKit safely', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const playwright = fs.readFileSync(path.join(__dirname, '..', '..', 'playwright.config.js'), 'utf8');
  const keyValidation = workflow.slice(workflow.indexOf('\n  release_environment:'), workflow.indexOf('\n  unit_tests:'));
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

  assert.match(workflow, /- 'beta\*\*'/);
  assert.match(workflow, /\^beta\[-_\]\?/);
  assert.match(keyValidation, /needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(publishJob, /needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(workflow, /Synchronize version for release validation[\s\S]*?if: needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(publishJob, /beta-\$\{RELEASE_VERSION\}\.zip/);
  assert.match(publishJob, /--prerelease/);
  assert.match(workflow, /npm audit --audit-level=high/);
  assert.match(playwright, /timeout: process\.env\.CI \? 60_000 : 30_000/);
  assert.match(playwright, /timeout: process\.env\.CI \? 10_000 : 5_000/);
  assert.match(workflow, /- project: firefox[\s\S]*?- project: firefox/);
  assert.match(workflow, /- project: webkit[\s\S]*?- project: webkit/);
  assert.match(workflow, /shard_args="--shard=\$\{\{ matrix\.shard \}\}\/\$\{\{ matrix\.shard_total \}\}"/);
  assert.match(workflow, /- project: firefox[\s\S]*?workers: 5/);
  assert.match(workflow, /- project: webkit[\s\S]*?workers: 5/);
  assert.match(workflow, /HOME: \/root/);
  assert.match(workflow, /- name: Run Playwright tests\r?\n        shell: bash\r?\n        run: \|/);
  assert.match(workflow, /npx playwright test --project=\$\{\{ matrix\.project \}\} --workers=\$\{\{ matrix\.workers \}\} \$shard_args/);
  assert.doesNotMatch(playwright, /name: 'mobile-webkit',[\s\S]*?workers:/);
});
