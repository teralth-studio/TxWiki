const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildMatrix, parseListedTests } = require('../../scripts/plan-playwright-shards.cjs');

test('playwright shard planning makes exact 100-test chunks with a remainder', () => {
  const tests = Array.from({ length: 285 }, (_, index) => (
    `[firefox] › profile.spec.js:${index + 1}:1 › test ${index + 1}`
  ));
  const matrix = buildMatrix([{ project: 'firefox', tests }]);

  assert.deepEqual(matrix.map(shard => shard.test_count), [100, 100, 85]);
  assert.deepEqual(matrix.map(shard => [shard.shard, shard.shard_total]), [[1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(matrix.flatMap(shard => shard.test_list.split('\n')), tests);
});

test('playwright list parser selects only the requested project tests', () => {
  const output = [
    'Listing tests:',
    '  [firefox] › profile.spec.js:1:1 › firefox test',
    '  [chromium] › profile.spec.js:1:1 › chromium test',
    'Total: 2 tests in 1 file',
  ].join('\n');

  assert.deepEqual(parseListedTests(output, 'firefox'), [
    '[firefox] › profile.spec.js:1:1 › firefox test',
  ]);
});
