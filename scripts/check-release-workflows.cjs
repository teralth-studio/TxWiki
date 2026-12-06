const REQUIRED_WORKFLOWS = [
  'codeql.yml',
  'dependency-review.yml',
  'njsscan.yml',
  'osv-scanner.yml',
  'security-checks.yml',
];

const POLL_INTERVAL_MS = 20_000;
const MAX_WAIT_MS = 60 * 60 * 1000;

function latestRun(runs) {
  return [...runs].sort((a, b) =>
    (b.run_number - a.run_number) || ((b.run_attempt || 1) - (a.run_attempt || 1)),
  )[0] || null;
}

function matchingRun(runs, sha, ref, allowMainFallback = false) {
  const matchingPushes = runs.filter(run => run.head_sha === sha && run.event === 'push');
  const onReleaseRef = matchingPushes.filter(run =>
    run.head_branch === ref || run.head_branch === `refs/tags/${ref}`,
  );
  if (onReleaseRef.length) return latestRun(onReleaseRef);
  const withoutBranch = matchingPushes.filter(run => !run.head_branch);
  if (withoutBranch.length) return latestRun(withoutBranch);
  if (allowMainFallback) return latestRun(matchingPushes.filter(run => run.head_branch === 'main'));
  return null;
}

function workflowRunState(run) {
  if (!run || run.status !== 'completed') return 'pending';
  return run.conclusion === 'success' ? 'success' : 'failure';
}

async function fetchWorkflowRuns({ repository, workflow, sha, token, fetchImpl = fetch }) {
  const url = new URL(`https://api.github.com/repos/${repository}/actions/workflows/${workflow}/runs`);
  url.searchParams.set('head_sha', sha);
  url.searchParams.set('per_page', '100');

  const response = await fetchImpl(url, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub returned ${response.status} for ${workflow}: ${body.slice(0, 300)}`);
  }

  const result = await response.json();
  if (!Array.isArray(result.workflow_runs))
    throw new Error(`GitHub returned an invalid workflow-run list for ${workflow}.`);
  return result.workflow_runs;
}

async function waitForRequiredWorkflows({
  repository,
  sha,
  ref,
  token,
  allowMainFallback = false,
  fetchImpl = fetch,
  log = console.log,
  timeoutMs = MAX_WAIT_MS,
  pollIntervalMs = POLL_INTERVAL_MS,
}) {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const states = await Promise.all(REQUIRED_WORKFLOWS.map(async workflow => {
      const runs = await fetchWorkflowRuns({ repository, workflow, sha, token, fetchImpl });
      const run = matchingRun(runs, sha, ref, allowMainFallback);
      return { workflow, run, state: workflowRunState(run) };
    }));

    const failed = states.filter(({ state }) => state === 'failure');
    if (failed.length) {
      throw new Error(`Required workflow(s) failed for ${ref}@${sha}: ${
        failed.map(({ workflow, run }) => `${workflow} (${run.conclusion})`).join(', ')
      }`);
    }

    if (states.every(({ state }) => state === 'success')) {
      log(`All required workflows passed for ${ref}@${sha}.`);
      return;
    }

    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for required workflows for ${ref}@${sha}: ${
        states.filter(({ state }) => state !== 'success').map(({ workflow, state }) => `${workflow} (${state})`).join(', ')
      }`);
    }

    log(`Waiting for required workflows: ${
      states.map(({ workflow, state }) => `${workflow}=${state}`).join(', ')
    }`);
    await new Promise(resolve => setTimeout(resolve, Math.min(pollIntervalMs, deadline - Date.now())));
  }
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY;
  const sha = process.env.RELEASE_SHA;
  const ref = process.env.RELEASE_REF;
  const token = process.env.GITHUB_TOKEN;
  const allowMainFallback = process.env.ALLOW_MAIN_FALLBACK === 'true';
  const missing = [
    ['GITHUB_REPOSITORY', repository],
    ['RELEASE_SHA', sha],
    ['RELEASE_REF', ref],
    ['GITHUB_TOKEN', token],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  await waitForRequiredWorkflows({ repository, sha, ref, token, allowMainFallback });
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  REQUIRED_WORKFLOWS,
  matchingRun,
  workflowRunState,
};
