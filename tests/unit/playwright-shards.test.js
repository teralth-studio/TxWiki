'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  createProjectPlan,
  parseTestCount,
  weightsFor,
} = require('../../scripts/plan-playwright-shards');

test('shard weights pack tests into at most 75 per shard', () => {
  assert.deepEqual(weightsFor(350, 5), [75, 75, 75, 75, 50]);
  assert.deepEqual(weightsFor(200, 3), [75, 75, 50]);
  assert.deepEqual(weightsFor(100, 2), [75, 25]);
});

test('planner creates five shards for 350 tests', () => {
  const plan = createProjectPlan(
    'chromium',
    350,
    (_project, shard, _total, weights) => weights[shard - 1],
  );

  assert.deepEqual(plan.map(({ test_count: count }) => count), [75, 75, 75, 75, 50]);
});

test('Chromium retains at least two shards when it has fewer than 75 tests', () => {
  const plan = createProjectPlan(
    'chromium',
    50,
    (_project, shard, _total, weights) => weights[shard - 1],
    2,
  );

  assert.equal(plan.length, 2);
  assert.deepEqual(plan.map(({ test_count: count }) => count), [25, 25]);
});

test('planner skips empty shards when Playwright cannot split an indivisible group', () => {
  const plan = createProjectPlan(
    'chromium',
    2,
    (_project, shard) => (shard === 1 ? 2 : 0),
    2,
  );

  assert.equal(plan.length, 1);
  assert.equal(plan[0].shard_total, 2);
  assert.equal(plan[0].test_count, 2);
});

test('planner avoids creating an empty Chromium job for a one-test suite', () => {
  const plan = createProjectPlan('chromium', 1, (_project, _shard, _total, weights) => weights[0]);

  assert.deepEqual(plan.map(({ test_count: count }) => count), [1]);
});

test('planner adds shards when Playwright grouping exceeds the cap', () => {
  const listShard = (_project, shard, total, weights) => {
    if (total === 1) return 301;
    if (total === 5) return [76, 75, 75, 75, 0][shard - 1];
    return [51, 50, 50, 50, 50, 50][shard - 1];
  };
  const plan = createProjectPlan('webkit', 301, listShard);

  assert.equal(plan.length, 6);
  assert.deepEqual(plan.map(({ test_count: count }) => count), [51, 50, 50, 50, 50, 50]);
  assert.ok(plan.every(({ test_count: count }) => count <= 75));
});

test('planner reports test-count inconsistencies and oversized indivisible groups', () => {
  assert.throws(
    () => createProjectPlan('firefox', 200, () => 99),
    /shard counts do not add up/,
  );
  assert.throws(
    () =>
      createProjectPlan('webkit', 200, (_project, shard) => (shard === 1 ? 200 : 0)),
    /cannot be split/,
  );
});

test('Playwright list output is parsed for plural and singular test counts', () => {
  assert.equal(parseTestCount('Running 350 tests using 2 workers\nTotal: 350 tests in 20 files'), 350);
  assert.equal(parseTestCount('Total: 1 test in 1 file'), 1);
  assert.throws(() => parseTestCount('Could not list tests'), /Could not read/);
});
