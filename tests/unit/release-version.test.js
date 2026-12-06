const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  releaseTagDetails,
  syncReleaseVersion,
  versionFromReleaseTag,
} = require('../../scripts/sync-release-version');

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
  for (const tag of ['1.6.5', 'v01.7.8', 'latest', 'v1.7', 'beta-latest', 'beta-1.8.0', 'release-1.02.3'])
    assert.throws(() => versionFromReleaseTag(tag), /RELEASE_TAG_INVALID/);
});

test('release version parser accepts beta and official tag formats', () => {
  for (const tag of ['beta12', 'beta-12', 'beta_12'])
    assert.equal(versionFromReleaseTag(tag), 'beta.12');
  assert.equal(versionFromReleaseTag('beta-0012'), 'beta.0012');
  for (const tag of [
    'release-1.0.0', 'release1.0.0', 'release_1.0.0',
    'v1.0.0', 'v-1.0.0', 'v_1.0.0',
  ])
    assert.equal(versionFromReleaseTag(tag), '1.0.0');
  assert.deepEqual(releaseTagDetails('beta_12'), { type: 'beta', version: '12' });
  assert.deepEqual(releaseTagDetails('release-1.0.0'), { type: 'official', version: '1.0.0' });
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

test('release workflow stages categories and retains bounded Playwright shards', () => {
  const yaml = require('yaml');
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const playwright = fs.readFileSync(path.join(__dirname, '..', '..', 'playwright.config.js'), 'utf8');
  const workflowFiles = fs.readdirSync(path.join(__dirname, '..', '..', '.github', 'workflows'))
    .filter(file => /\.ya?ml$/i.test(file));
  const parsedWorkflow = yaml.parse(workflow);
  const jobs = parsedWorkflow.jobs;
  const needs = job => [].concat(jobs[job].needs || []);
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

  assert.deepEqual(workflowFiles, ['release.yml']);
  assert.deepEqual(needs('release_environment'), []);
  assert.deepEqual(needs('package_prepare'), []);
  assert.deepEqual(needs('category1_complete'), ['prepare', 'release_environment', 'package_prepare']);
  for (const job of ['codeql', 'njsscan', 'osv_scan', 'osv_scan_pr', 'secret_scan', 'dependency_audit', 'workflow_security']) {
    assert.deepEqual(needs(job), ['category1_complete']);
    assert.match(jobs[job].if, /always\(\).*needs\.category1_complete\.result == 'success'/);
  }
  assert.deepEqual(needs('osv_complete'), ['osv_scan', 'osv_scan_pr']);
  assert.deepEqual(needs('security_complete'), [
    'category1_complete', 'codeql', 'njsscan', 'osv_scan', 'osv_scan_pr',
    'osv_complete', 'secret_scan', 'dependency_audit', 'workflow_security',
  ]);
  assert.deepEqual(needs('playwright_plan'), ['security_complete']);
  assert.deepEqual(needs('playwright'), ['security_complete', 'playwright_plan']);
  assert.match(jobs.playwright_plan.if, /always\(\).*needs\.security_complete\.result == 'success'/);
  assert.match(jobs.playwright.if, /always\(\).*needs\.security_complete\.result == 'success'.*needs\.playwright_plan\.result == 'success'/);
  assert.equal(jobs.playwright.strategy['fail-fast'], true);
  assert.deepEqual(needs('category3_complete'), ['security_complete', 'playwright_plan', 'playwright']);
  assert.match(workflow, /tags:\s*\n\s*- 'beta\*'\s*\n\s*- 'release\*'\s*\n\s*- 'v\*'/);
  assert.match(workflow, /releaseTagDetails/);
  assert.match(workflow, /UPDATE_SIGNING_KEY/);
  assert.match(workflow, /npm run test:unit/);
  assert.match(workflow, /github\/codeql-action\/upload-sarif/);
  assert.match(workflow, /njsscan-results\.sarif/);
  assert.match(workflow, /njsscan==0\.4\.3/);
  assert.match(workflow, /libsast==3\.2\.0/);
  assert.match(workflow, /njsscan \. --sarif --output njsscan-results\.sarif/);
  assert.match(workflow, /osv-scanner-reusable/);
  assert.match(workflow, /gitleaks-results\.sarif/);
  assert.match(workflow, /npm-audit\.sarif/);
  assert.match(workflow, /advanced-security: \$\{\{ github\.event_name != 'pull_request'/);
  assert.match(workflow, /name: Generate 100-test shard matrix/);
  assert.match(workflow, /matrix: \$\{\{ fromJSON\(needs\.playwright_plan\.outputs\.matrix\) \}\}/);
  assert.match(workflow, /Upload Playwright report/);
  assert.match(workflow, /Upload Playwright test results/);
  assert.match(workflow, /needs\.category3_complete\.result == 'success'/);
  assert.match(publishJob, /beta-\$\{RELEASE_VERSION\}\.zip/);
  assert.match(publishJob, /--prerelease/);
  assert.match(playwright, /timeout: process\.env\.CI \? 60_000 : 30_000/);
  assert.match(playwright, /timeout: process\.env\.CI \? 10_000 : 5_000/);
  assert.match(playwright, /workers: process\.env\.CI \? '50%' : undefined/);
  assert.match(playwright, /process\.env\.GITHUB_ACTIONS === 'true'[\s\S]*?github[\s\S]*?html/);
  assert.match(workflow, /--test-list=playwright-shard\.list/);
  assert.doesNotMatch(workflow, /--workers=/);
});
