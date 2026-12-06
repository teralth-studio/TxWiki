const { execFileSync } = require('node:child_process');

const SHARD_SIZE = 100;
const PROJECTS = ['chromium', 'firefox', 'webkit', 'mobile-chromium', 'mobile-webkit'];

function parseListedTests(output, project) {
  const cleanOutput = output.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '');
  const prefix = `[${project}] › `;
  return cleanOutput
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.startsWith(prefix));
}

function buildMatrix(projectTests, shardSize = SHARD_SIZE) {
  if (!Number.isInteger(shardSize) || shardSize < 1) {
    throw new TypeError('shardSize must be a positive integer');
  }

  return projectTests.flatMap(({ project, tests }) => {
    if (typeof project !== 'string' || !project || !Array.isArray(tests) || tests.length === 0) {
      throw new TypeError(`Expected a project with at least one listed test: ${project}`);
    }

    const shardTotal = Math.ceil(tests.length / shardSize);
    return Array.from({ length: shardTotal }, (_, index) => {
      const shardTests = tests.slice(index * shardSize, (index + 1) * shardSize);
      return {
        project,
        shard: index + 1,
        shard_total: shardTotal,
        test_count: shardTests.length,
        test_list: shardTests.join('\n'),
      };
    });
  });
}

function plan() {
  const cliPath = require.resolve('@playwright/test/cli');
  const projectTests = PROJECTS.map(project => {
    const output = execFileSync(
      process.execPath,
      [cliPath, 'test', '--list', '--reporter=list', `--project=${project}`],
      {
        encoding: 'utf8',
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      },
    );
    return { project, tests: parseListedTests(output, project) };
  });

  return { include: buildMatrix(projectTests) };
}

if (require.main === module) {
  process.stdout.write(`matrix=${JSON.stringify(plan())}\n`);
}

module.exports = { buildMatrix, parseListedTests, SHARD_SIZE };
