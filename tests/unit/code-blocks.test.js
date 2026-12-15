const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const sanitizeHtml = require('sanitize-html');

const root = path.join(__dirname, '..', '..');
const ts = require('typescript');
const source = fs.readFileSync(path.join(root, 'custom/templates/default/src/components/blocks/code.tsx'), 'utf8');
const start = source.indexOf('const KEYWORDS');
const end = source.indexOf('export type CodeFile', start);
const implementation = ts.transpileModule(source.slice(start, end), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const context = { exports: {} };
vm.runInNewContext(implementation, context);
const { tokenize } = context.exports;

test('the code renderer highlights its selectable languages without losing source characters', () => {
  for (const language of ['ts','js','python','bash','json','html','css']) {
    const line = '  return "<tag>" + 2;  ';
    const tokens = tokenize(line,language);
    assert.equal(tokens.map(token=>token.s).join(''),line);
    assert.ok(tokens.some(token=>token.c==='tok-k'));
    assert.ok(tokens.some(token=>token.c==='tok-s'));
    assert.ok(tokens.some(token=>token.c==='tok-n'));
  }
  assert.equal(tokenize('# comment','yaml')[0].c,'tok-c');
});

test('editor code text preserves line breaks, blank lines, indentation and literal markup', () => {
  const code = '# title\n  key: "value"\n\n<tag>\nlast';
  const text = code.split('\n').map(line => tokenize(line,'yaml').map(token=>token.s).join('')).join('\n');
  assert.equal(text,code);
});

test('server sanitation retains code blocks without executing their contents', () => {
  const policy = require('../../scripts/page-html-policy');
  const input = '<div class="code-block"><div class="code-block-heading"><span class="code-format-label" data-language="yaml">YAML</span></div><pre><code># hello\nkey: &lt;script&gt;\n</code></pre></div><script>alert(1)</script>';
  const output = sanitizeHtml(input, policy);
  assert.match(output, /<pre><code># hello\nkey: &lt;script&gt;\n<\/code><\/pre>/);
  assert.match(output, /data-language="yaml"/);
  assert.doesNotMatch(output, /<script>/);
});

test('server sanitation preserves nested spoilers and rich content without unsafe attributes', () => {
  const policy = require('../../scripts/page-html-policy');
  const input = '<details class="wiki-spoiler" open onclick="alert(1)"><summary><i class="spoiler-icon fa-solid fa-eye-slash"></i><span class="spoiler-title">Reveal</span></summary><div class="spoiler-body"><div class="hint success"><span class="hint-body"><strong>Safe</strong></span></div><div class="code-block"><pre><code>&lt;script&gt;</code></pre></div><details class="wiki-spoiler"><summary>Nested</summary><div class="spoiler-body">Hidden</div></details><script>alert(1)</script></div></details>';
  const output = sanitizeHtml(input, policy);
  assert.equal((output.match(/<details class="wiki-spoiler">/g) || []).length, 2);
  assert.match(output, /class="hint success"/);
  assert.match(output, /<pre><code>&lt;script&gt;<\/code><\/pre>/);
  assert.doesNotMatch(output, /onclick|<script>| open/);
});
