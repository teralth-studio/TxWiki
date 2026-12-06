const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const YAML = require('yaml');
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

test('release workflow dynamically shards every Playwright project safely', () => {
  const workflowsDirectory = path.join(__dirname, '..', '..', '.github', 'workflows');
  const workflow = fs.readFileSync(path.join(workflowsDirectory, 'release.yml'), 'utf8');
  const codeqlWorkflow = fs.readFileSync(path.join(workflowsDirectory, 'codeql.yml'), 'utf8');
  const njsscanWorkflow = fs.readFileSync(path.join(workflowsDirectory, 'njsscan.yml'), 'utf8');
  const osvWorkflow = fs.readFileSync(path.join(workflowsDirectory, 'osv-scanner.yml'), 'utf8');
  const playwrightWorkflow = fs.readFileSync(path.join(workflowsDirectory, 'playwright.yml'), 'utf8');
  const playwright = fs.readFileSync(path.join(__dirname, '..', '..', 'playwright.config.js'), 'utf8');
  const shardPlanner = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'plan-playwright-shards.js'), 'utf8');
  const releaseConfig = YAML.parse(workflow);
  const playwrightConfig = YAML.parse(playwrightWorkflow);
  const keyValidation = workflow.slice(workflow.indexOf('\n  release_environment:'), workflow.indexOf('\n  unit_tests:'));
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));
  const requiredChecks = [
    'unit_tests',
    'codeql',
    'njsscan',
    'osv_scanner',
    'dependency_audit',
    'secret_scan',
    'workflow_security',
  ];

  assert.match(workflow, /- 'beta\*\*'/);
  assert.match(workflow, /merge_group:/);
  assert.match(workflow, /\^beta\[-_\]\?/);
  assert.match(keyValidation, /needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(publishJob, /needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(workflow, /Synchronize version for release validation[\s\S]*?if: needs\.prepare\.outputs\.release_type == 'official' \|\| needs\.prepare\.outputs\.release_type == 'beta'/);
  assert.match(publishJob, /beta-\$\{RELEASE_VERSION\}\.zip/);
  assert.match(publishJob, /--prerelease/);
  assert.match(publishJob, /--latest/);
  assert.match(workflow, /npm audit --audit-level=high/);
  assert.match(playwright, /timeout: 60_000/);
  assert.match(playwright, /timeout: 10_000/);
  assert.match(playwright, /workers: process\.env\.CI \? 2 : 4/);
  assert.match(playwright, /navigationTimeout: 45_000/);
  assert.match(workflow, /playwright_matrix: \$\{\{ steps\.playwright\.outputs\.matrix \}\}/);
  assert.match(playwrightWorkflow, /matrix: \$\{\{ fromJSON\(inputs\.matrix\) \}\}/);
  assert.match(playwrightWorkflow, /PWTEST_SHARD_WEIGHTS: \$\{\{ matrix\.weights \}\}/);
  assert.match(playwrightWorkflow, /--shard=\$\{\{ matrix\.shard \}\}\/\$\{\{ matrix\.shard_total \}\}/);
  assert.match(shardPlanner, /maxTestsPerShard = 75/);
  assert.match(shardPlanner, /workers = 2/);
  assert.match(shardPlanner, /'chromium', 'firefox', 'webkit'/);
  assert.match(playwrightWorkflow, /HOME: \/root/);
  assert.match(playwrightWorkflow, /- name: Run Playwright tests\r?\n        shell: bash\r?\n        env:/);
  assert.match(playwrightWorkflow, /npx playwright test --project=\$\{\{ matrix\.project \}\} --workers=2 --shard=/);
  assert.doesNotMatch(playwrightWorkflow, /--workers=10/);
  assert.doesNotMatch(playwright, /name: 'mobile-webkit',[\s\S]*?workers:/);

  assert.equal(releaseConfig.jobs.codeql.uses, './.github/workflows/codeql.yml');
  assert.equal(releaseConfig.jobs.njsscan.uses, './.github/workflows/njsscan.yml');
  assert.equal(releaseConfig.jobs.osv_scanner.uses, './.github/workflows/osv-scanner.yml');
  assert.equal(releaseConfig.jobs.playwright.uses, './.github/workflows/playwright.yml');
  assert.deepEqual(releaseConfig.jobs.playwright.needs, ['prepare', ...requiredChecks]);
  assert.ok(releaseConfig.jobs.publish.needs.includes('playwright'));
  assert.ok(requiredChecks.every(job => releaseConfig.jobs.playwright.needs.includes(job)));
  assert.ok(releaseConfig.jobs.playwright.if === undefined, 'Playwright must use the default success gate');
  assert.ok(YAML.parse(codeqlWorkflow).on.workflow_call);
  assert.ok(playwrightConfig.on.workflow_call);
  assert.ok(YAML.parse(njsscanWorkflow).on.workflow_call);
  assert.ok(YAML.parse(osvWorkflow).on.workflow_call);
  assert.match(njsscanWorkflow, /Fail if NJSSCAN failed or reported findings/);
  assert.match(osvWorkflow, /fail-on-vuln: true/);
  assert.doesNotMatch(njsscanWorkflow, /\|\| true/);
});
