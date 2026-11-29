'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sanitize = require('sanitize-html');
const { parseDocument } = require('htmlparser2');
const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n'), context = {};
context.policy = require('../../scripts/page-html-policy.js');
const clean = html => sanitize(html, context.policy);
test('page sanitizer strips nested internal content before it can reach readers or previews', () => {
  const html = '<p>Visible</p><div data-internal="true"><blockquote><details><summary>SECRET_TITLE</summary><p>SECRET_BODY</p></details></blockquote></div><p>After</p>';
  assert.equal(clean(html), '<p>Visible</p><p>After</p>');
});
test('TinyMCE output cannot restore active HTML, unsafe styles or clobbering IDs', () => {
  for (const html of [
    '<img src=x onerror="window.__xss=1"><svg onload="window.__xss=1"></svg>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--><img src=1 onerror=window.__xss=1>">',
    '<details ontoggle="window.__xss=1"><summary>Safe</summary></details>',
    '<a href="javascript:alert(1)">Unsafe</a><span style="color:expression(alert(1));background:url(https://evil.invalid)">Text</span>',
    '<form id="location"><input name="document"></form><p id="window">Text</p>',
    '<svg><foreignObject><iframe srcdoc="<script>alert(1)</script>"></iframe></foreignObject></svg>',
  ]) {
    const visit = node => {
      assert.ok(!['script','svg','math','style','form'].includes(node.name));
      for (const [name,value] of Object.entries(node.attribs || {})) {
        assert.ok(!/^on/i.test(name) && name !== 'srcdoc' && name !== 'id');
        if (['href','src'].includes(name)) assert.doesNotMatch(value, /^javascript:/i);
        if (name === 'style') assert.doesNotMatch(value, /expression\(|url\(/i);
      }
      (node.children || []).forEach(visit);
    };
    visit(parseDocument(clean(html)));
  }
});
test('iframe host checks and sandbox cannot be overridden through source HTML', () => {
  for (const url of ['https://www.youtube-nocookie.com.evil.invalid/embed/a', 'https://evil.invalid/www.youtube-nocookie.com', 'javascript:alert(1)', '//www.youtube-nocookie.com/embed/a']) assert.doesNotMatch(clean('<iframe src="'+url+'" srcdoc="attack()" onload="attack()"></iframe>'), /src="/);
  const html=clean('<iframe src="https://www.youtube-nocookie.com/embed/a" sandbox="allow-top-navigation" srcdoc="attack()" onload="attack()"></iframe>');
  assert.match(html,/sandbox="allow-scripts allow-same-origin allow-presentation"/); assert.match(html,/referrerpolicy="no-referrer"/); assert.doesNotMatch(html,/allow-top-navigation|srcdoc|onload/);
  assert.match(clean('<a target="_blank" href="https://example.com">Link</a>'),/rel="noopener noreferrer"/);
});
test('native table merging survives sanitation with bounded spans', () => {
  const result=clean('<table><tr><th scope="col" colspan="2">Title</th><td rowspan="999999999">Text</td></tr></table>');
  assert.match(result,/scope="col" colspan="2"/);assert.doesNotMatch(result,/999999999/);
});
