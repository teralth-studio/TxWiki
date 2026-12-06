'use strict';

const fs = require('node:fs');

const levels = {
  critical: 'error',
  high: 'error',
  moderate: 'warning',
  low: 'note',
};

const scores = {
  critical: '9.0',
  high: '7.0',
  moderate: '5.0',
  low: '3.0',
};

function npmAuditToSarif(report) {
  if (!report || !report.metadata || !report.vulnerabilities || report.error)
    throw new Error('npm audit did not return a complete dependency report.');

  const entries = Object.entries(report.vulnerabilities);
  const rules = entries.map(([name, vulnerability]) => {
    const advisories = (vulnerability.via || []).filter(item => item && typeof item === 'object');
    const title = advisories.map(item => item.title).filter(Boolean).join('; ');
    const url = advisories
      .map(item => item.url)
      .find(value => typeof value === 'string' && value.startsWith('https://'));

    return {
      id: `npm-audit/${encodeURIComponent(name)}`,
      shortDescription: { text: `Vulnerable npm dependency: ${name}` },
      fullDescription: { text: title || `${name} has a known ${vulnerability.severity} vulnerability.` },
      ...(url ? { helpUri: url } : {}),
      properties: {
        tags: ['security', 'dependencies', 'npm-audit'],
        'security-severity': scores[vulnerability.severity] || '1.0',
      },
    };
  });
  const results = entries.map(([name, vulnerability], index) => ({
    ruleId: rules[index].id,
    ruleIndex: index,
    level: levels[vulnerability.severity] || 'warning',
    message: {
      text: `${name} (${vulnerability.severity}): ${vulnerability.range || 'affected versions reported by npm audit'}`,
    },
    locations: [{
      physicalLocation: {
        artifactLocation: { uri: 'package-lock.json' },
        region: { startLine: 1, startColumn: 1 },
      },
    }],
  }));

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'npm audit', rules } },
      automationDetails: { id: 'npm-audit' },
      results,
    }],
  };
}

if (require.main === module) {
  try {
    const [inputPath, outputPath] = process.argv.slice(2);
    if (!inputPath || !outputPath) throw new Error('Expected input and output file paths.');
    const report = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const sarif = npmAuditToSarif(report);
    fs.writeFileSync(outputPath, `${JSON.stringify(sarif)}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { npmAuditToSarif };
