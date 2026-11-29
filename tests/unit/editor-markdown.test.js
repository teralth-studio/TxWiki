const test = require('node:test'),
  assert = require('node:assert/strict');
const { importRichMarkdown, exportMarkdown } = require('../../scripts/editor-markdown');
test('rich Markdown imports semantic blocks, formulas and tasks without active HTML', () => {
  const result = importRichMarkdown(
    '# Title\n\n> [!NOTE]\n> A note\n\n- [x] Done\n\nInline $x^2$\n\n$$\na+b\n$$\n\n```mermaid\nflowchart TD\n A --> B\n```\n\n<details><summary>More</summary><p>Body</p></details>\n\n<script>alert(1)</script><img src=x onerror=alert(1)>',
  );
  for (const part of [
    'data-callout="info"',
    'type="checkbox"',
    'data-math="inline"',
    'data-math="block"',
    'data-diagram="mermaid"',
    '<details>',
  ])
    assert.ok(result.html.includes(part), part);
  assert.doesNotMatch(result.html, /onerror|<script|alert\(/);
});
test('Markdown exports omit private notes and preserve semantic blocks on reimport', () => {
  const input =
    '<h1>Guide</h1><aside data-internal="true"><p>PRIVATE</p></aside><section class="wiki-steps"><section class="wiki-step"><h3>Install</h3><div class="wiki-item-body"><p>Body</p></div></section></section><span data-math="inline">a+b</span><pre><code class="language-js">a\n\n\nb</code></pre>';
  const exported = exportMarkdown(input);
  assert.doesNotMatch(exported.markdown, /PRIVATE|data-internal/);
  const imported = importRichMarkdown(exported.markdown);
  assert.match(imported.html, /class="wiki-steps"/);
  assert.match(imported.html, /data-math="inline"/);
  assert.match(imported.html, /a\n\n\nb/);
});
