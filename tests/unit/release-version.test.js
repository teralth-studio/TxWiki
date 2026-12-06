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
const {
  REQUIRED_WORKFLOWS,
  matchingRun,
  workflowRunState,
} = require('../../scripts/check-release-workflows.cjs');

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

test('release workflow gates publishing on separate security workflows', () => {
  const yaml = require('yaml');
  const projectRoot = path.join(__dirname, '..', '..');
  const workflow = fs.readFileSync(path.join(projectRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  const securityWorkflow = fs.readFileSync(path.join(projectRoot, '.github', 'workflows', 'security-checks.yml'), 'utf8');
  const playwright = fs.readFileSync(path.join(__dirname, '..', '..', 'playwright.config.js'), 'utf8');
  const parsedWorkflow = yaml.parse(workflow);
  const parsedSecurityWorkflow = yaml.parse(securityWorkflow);
  const jobs = parsedWorkflow.jobs;
  const needs = job => [].concat(jobs[job].needs || []);
  const publishJob = workflow.slice(workflow.indexOf('\n  publish:'));

  assert.deepEqual(needs('release_environment'), []);
  assert.deepEqual(needs('package_prepare'), []);
  assert.deepEqual(needs('category1_complete'), ['prepare', 'release_environment', 'package_prepare']);
  for (const job of ['codeql', 'njsscan', 'osv_scan', 'osv_scan_pr', 'osv_complete', 'workflow_security', 'security_complete', 'secret_scan', 'dependency_audit'])
    assert.equal(jobs[job], undefined, `${job} must remain outside the release workflow`);
  assert.equal(jobs.playwright_plan.name, 'Category 3 - plan Playwright shards');
  assert.deepEqual(needs('playwright_plan'), ['category1_complete']);
  assert.deepEqual(needs('playwright'), ['category1_complete', 'playwright_plan']);
  assert.equal(jobs.playwright.strategy['fail-fast'], true);
  assert.equal(jobs.category3_complete.name, 'Category 3 - Playwright complete');
  assert.deepEqual(needs('category3_complete'), ['category1_complete', 'playwright_plan', 'playwright']);
  assert.match(jobs.category3_complete.if, /needs\.playwright\.result == 'success'/);
  assert.deepEqual(needs('external_security_gate'), ['prepare', 'category3_complete']);
  assert.match(jobs.external_security_gate.if, /needs\.category3_complete\.result == 'success'/);
  assert.match(jobs.external_security_gate.steps.at(-1).run, /scripts\/check-release-workflows\.cjs/);
  assert.equal(jobs.publish.name, 'Category 4 - finalize and publish release');
  assert.ok(needs('publish').includes('external_security_gate'));
  assert.match(jobs.publish.if, /needs\.external_security_gate\.result == 'success'/);
  assert.match(workflow, /tags:\s*\n\s*- 'beta\*'\s*\n\s*- 'release\*'\s*\n\s*- 'v\*'/);
  assert.match(workflow, /releaseTagDetails/);
  assert.match(workflow, /UPDATE_SIGNING_KEY/);
  assert.match(workflow, /npm run test:unit/);
  assert.doesNotMatch(workflow, /gitleaks|npm audit/i);
  assert.match(securityWorkflow, /gitleaks-results\.sarif/);
  assert.match(securityWorkflow, /gitleaks\/v8@v8\.30\.1/);
  assert.match(securityWorkflow, /npm audit --audit-level=low --json/);
  assert.match(securityWorkflow, /npm-audit\.sarif/);
  assert.deepEqual(Object.keys(parsedSecurityWorkflow.jobs).sort(), ['gitleaks', 'npm_audit']);
  assert.deepEqual(REQUIRED_WORKFLOWS, [
    'codeql.yml',
    'dependency-review.yml',
    'njsscan.yml',
    'osv-scanner.yml',
    'security-checks.yml',
  ]);
  for (const workflowName of REQUIRED_WORKFLOWS) {
    const externalWorkflow = fs.readFileSync(path.join(projectRoot, '.github', 'workflows', workflowName), 'utf8');
    assert.match(externalWorkflow, /tags:\s*\[\s*"beta\*"\s*,\s*"release\*"\s*,\s*"v\*"\s*\]|tags:\s*\n\s*- 'beta\*'\s*\n\s*- 'release\*'\s*\n\s*- 'v\*'/, `${workflowName} must run on release tags`);
  }
  assert.match(workflow, /name: Generate 100-test shard matrix/);
  assert.match(workflow, /matrix: \$\{\{ fromJSON\(needs\.playwright_plan\.outputs\.matrix\) \}\}/);
  assert.match(workflow, /Upload Playwright report/);
  assert.match(workflow, /Upload Playwright test results/);
  assert.match(publishJob, /beta-\$\{RELEASE_VERSION\}\.zip/);
  assert.match(publishJob, /--prerelease/);
  assert.match(playwright, /timeout: process\.env\.CI \? 60_000 : 30_000/);
  assert.match(playwright, /timeout: process\.env\.CI \? 10_000 : 5_000/);
  assert.match(playwright, /workers: process\.env\.CI \? '50%' : undefined/);
  assert.match(playwright, /process\.env\.GITHUB_ACTIONS === 'true'[\s\S]*?github[\s\S]*?html/);
  assert.match(workflow, /--test-list=playwright-shard\.list/);
  assert.doesNotMatch(workflow, /--workers=/);
});

test('release security gate matches only successful runs for the release SHA and ref', () => {
  const baseRun = {
    event: 'push',
    head_sha: 'release-sha',
    head_branch: 'beta-17',
    status: 'completed',
    conclusion: 'success',
    run_number: 4,
  };
  assert.equal(matchingRun([baseRun], 'release-sha', 'beta-17'), baseRun);
  const tagRunWithoutBranch = { ...baseRun, head_branch: null };
  assert.equal(matchingRun([tagRunWithoutBranch], 'release-sha', 'beta-17'), tagRunWithoutBranch);
  assert.equal(matchingRun([baseRun], 'different-sha', 'beta-17'), null);
  assert.equal(matchingRun([baseRun], 'release-sha', 'beta-18'), null);
  assert.equal(workflowRunState(baseRun), 'success');
  assert.equal(workflowRunState({ ...baseRun, conclusion: 'failure' }), 'failure');
  assert.equal(workflowRunState({ ...baseRun, status: 'in_progress' }), 'pending');
});

test('manual release validation may reuse checks for the exact current main commit', () => {
  const mainRun = {
    event: 'push',
    head_sha: 'main-sha',
    head_branch: 'main',
    status: 'completed',
    conclusion: 'success',
    run_number: 9,
  };
  assert.equal(matchingRun([mainRun], 'main-sha', 'beta-17'), null);
  assert.equal(matchingRun([mainRun], 'main-sha', 'beta-17', true), mainRun);
});

test('CodeQL excludes test-only fixtures from its security analysis', () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const yaml = require('yaml');
  const workflow = yaml.parse(fs.readFileSync(path.join(projectRoot, '.github', 'workflows', 'codeql.yml'), 'utf8'));
  const config = yaml.parse(fs.readFileSync(path.join(projectRoot, '.github', 'codeql', 'codeql-config.yml'), 'utf8'));
  const initStep = workflow.jobs.analyze.steps.find(step => step.name === 'Initialize CodeQL');

  assert.equal(initStep.with['config-file'], './.github/codeql/codeql-config.yml');
  assert.ok(config['paths-ignore'].includes('tests/**'));
});
