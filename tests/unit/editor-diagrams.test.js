const test = require('node:test'),
  assert = require('node:assert/strict');
const { validatePlantUml, sanitizeSvg, renderPlantUml } = require('../../scripts/editor-diagrams');
test('PlantUML is disabled until an owner server is configured and cannot include external resources', async () => {
  await assert.rejects(() => renderPlantUml('@startuml\nA -> B\n@enduml', { plantumlEnabled: false }), {
    status: 404,
  });
  for (const value of [
    '!include /etc/passwd',
    '@startuml\n!includeurl https://evil.test\n@enduml',
    '%load_json("x")',
    '<img:file:///etc/passwd>',
    '[[https://evil.test]]',
  ])
    assert.throws(() => validatePlantUml(value));
  const svg = sanitizeSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><foreignObject><iframe src="https://evil.test"></iframe></foreignObject><a href="javascript:alert(1)"><text>Bad</text></a><script>alert(1)</script><path d="M0 0 L10 10" stroke="#fff"/></svg>',
  );
  assert.doesNotMatch(svg, /onload|iframe|foreignObject|javascript:|<script|<a /);
  assert.match(svg, /<path/);
});
