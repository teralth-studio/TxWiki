const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

test('background worker processes a claimed mail job and records delivery failures', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const start = source.indexOf('let jobWorkerBusy = false,');
  const end = source.indexOf('\nfunction startBackgroundJobWorker()', start);
  const plainTextStart = source.indexOf('function htmlToPlainText(');
  const plainTextEnd = source.indexOf('\nconst emailTemplate', plainTextStart);
  assert.ok(start >= 0 && end > start);
  assert.ok(plainTextStart >= 0 && plainTextEnd > plainTextStart);
  for (const fail of [false, true]) {
    const calls = [], messages = [], errors = [], historyUpdates = [];
    const job = { id: 17, job_type: 'mail', payload: 'encrypted', attempts: 1 };
    const context = {
      require,
      crypto: { randomUUID: () => 'test-lock' },
      activeDatabaseType: 'mysql',
      pool: {
        async execute(sql, params) {
          calls.push({ sql, params });
          return [{ affectedRows: 1 }];
        },
      },
      query: async sql => sql.startsWith('SELECT id,job_type') ? [job] : [],
      decryptJobPayload: () => ({ to: 'example', subject: 'subject', html: 'body' }),
      mailer: {},
      mail: async (...args) => {
        messages.push(args);
        if (fail) throw Object.assign(new Error('delivery failure'), { code: 'ETIMEDOUT' });
      },
      updateJobHistory: async (...args) => historyUpdates.push(args),
      console: { error: (...args) => errors.push(args.join(' ')) },
      setInterval: () => ({ unref() {} }),
      clearInterval() {},
    };
    vm.runInNewContext(source.slice(plainTextStart, plainTextEnd), context);
    vm.runInNewContext(source.slice(start, end), context);
    await context.pumpBackgroundJobs();
    assert.equal(messages.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(messages[0])), ['example', 'subject', { text: 'body' }]);
    if (fail) {
      const retry = calls.find(call => call.sql.includes('SET status=?,payload=IF'));
      assert.ok(retry);
      assert.equal(retry.params[0], 'queued');
      assert.equal(retry.params[3], 'ETIMEDOUT');
      assert.deepEqual(historyUpdates, [[17, 'running'], [17, 'queued', null]]);
      assert.match(errors[0], /ETIMEDOUT/);
    } else {
      assert.ok(calls.some(call => call.sql.includes("SET status='done',payload=NULL")));
      assert.deepEqual(historyUpdates, [[17, 'running'], [17, 'success']]);
      assert.equal(errors.length, 0);
    }
  }
});
