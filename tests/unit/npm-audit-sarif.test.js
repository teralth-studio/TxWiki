'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { npmAuditToSarif } = require('../../scripts/security/npm-audit-to-sarif');

test('npm audit vulnerabilities become stable SARIF alerts with package locations', () => {
  const sarif = npmAuditToSarif({
    metadata: { vulnerabilities: { total: 1 } },
    vulnerabilities: {
      express: {
        severity: 'high',
        range: '<5.3.0',
        via: [{ title: 'Example advisory', url: 'https://example.test/advisory' }],
      },
    },
  });

  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].tool.driver.name, 'npm audit');
  assert.equal(sarif.runs[0].automationDetails.id, 'npm-audit');
  assert.equal(sarif.runs[0].tool.driver.rules[0].id, 'npm-audit/express');
  assert.equal(sarif.runs[0].tool.driver.rules[0].helpUri, 'https://example.test/advisory');
  assert.equal(sarif.runs[0].results[0].level, 'error');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'package-lock.json');
});

test('npm audit conversion rejects incomplete or failed audit output', () => {
  assert.throws(() => npmAuditToSarif({}), /complete dependency report/);
  assert.throws(
    () => npmAuditToSarif({ error: { code: 'ENOAUDIT' }, metadata: {}, vulnerabilities: {} }),
    /complete dependency report/,
  );
});
