'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const projects = ['chromium', 'firefox', 'webkit', 'mobile-chromium', 'mobile-webkit'];
const maxTestsPerShard = 75;
const workers = 2;

function weightsFor(testCount, shardTotal) {
  const capacityBeforeLastShard = maxTestsPerShard * (shardTotal - 1);
  if (testCount <= capacityBeforeLastShard) {
    const base = Math.floor(testCount / shardTotal);
    const remainder = testCount % shardTotal;
    return Array.from({ length: shardTotal }, (_, index) => base + (index < remainder ? 1 : 0));
  }

  let remaining = testCount;
  return Array.from({ length: shardTotal }, () => {
    const weight = Math.min(maxTestsPerShard, remaining);
    remaining -= weight;
    return weight;
  });
}

function createProjectPlan(project, testCount, listShard, minimumShards = 1) {
  if (!Number.isInteger(testCount) || testCount < 1)
    throw new Error(`${project} must contain at least one Playwright test.`);

  const initialShards = Math.max(minimumShards, Math.ceil(testCount / maxTestsPerShard));
  const lastAttempt = Math.max(
    initialShards,
    Math.min(testCount, Math.ceil(testCount / maxTestsPerShard) + 10),
  );

  for (let shardTotal = initialShards; shardTotal <= lastAttempt; shardTotal++) {
    const weights = weightsFor(testCount, shardTotal);
    const counts = Array.from({ length: shardTotal }, (_, index) =>
      listShard(project, index + 1, shardTotal, weights),
    );
    if (counts.some((count) => !Number.isInteger(count) || count < 0))
      throw new Error(`${project} returned an invalid test count for a shard.`);
    if (counts.reduce((sum, count) => sum + count, 0) !== testCount)
      throw new Error(`${project} shard counts do not add up to its ${testCount} tests.`);
    if (counts.every((count) => count <= maxTestsPerShard)) {
      return counts
        .map((count, index) => ({
          project,
          shard: index + 1,
          shard_total: shardTotal,
          weights: weights.join(':'),
          test_count: count,
        }))
        .filter((shard) => shard.test_count > 0);
    }
  }

  throw new Error(
    `${project} cannot be split into shards of at most ${maxTestsPerShard} tests. ` +
      'Check for indivisible serial test groups.',
  );
}

function parseTestCount(output) {
  const match = output.match(/^\s*Total:\s*(\d+)\s+tests?\s+in\b/im);
  if (!match) throw new Error('Could not read the Playwright test count from --list output.');
  return Number(match[1]);
}

function playwrightTestCount(project, shard, shardTotal, weights) {
  const cli = require.resolve('@playwright/test/cli');
  const args = [cli, 'test', '--list', '--reporter=list', `--project=${project}`];
  if (shardTotal > 1) args.push(`--shard=${shard}/${shardTotal}`);

  const env = {
    PATH: process.env.PATH || '',
    HOME: process.env.HOME || '',
    CI: 'true',
  };
  for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  if (weights) env.PWTEST_SHARD_WEIGHTS = weights.join(':');

  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${project} --list failed for shard ${shard}/${shardTotal}:\n${result.stderr || result.stdout}`,
    );
  }
  return parseTestCount(result.stdout);
}

function planPlaywrightMatrix(listShard = playwrightTestCount) {
  const include = [];
  for (const project of projects) {
    const total = listShard(project, 1, 1, null);
    const minimumShards = project === 'chromium' && total > 1 ? 2 : 1;
    const plan = createProjectPlan(project, total, listShard, minimumShards);
    include.push(...plan);
    for (const shard of plan) {
      console.error(
        `${project} shard ${shard.shard}/${shard.shard_total}: ${shard.test_count} tests, ${workers} workers`,
      );
    }
  }
  return { include };
}

if (require.main === module) {
  try {
    process.stdout.write(JSON.stringify(planPlaywrightMatrix()));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { createProjectPlan, parseTestCount, planPlaywrightMatrix, weightsFor };
