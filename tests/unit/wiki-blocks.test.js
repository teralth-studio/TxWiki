'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const sanitize=require('sanitize-html');
const policy=require('../../scripts/page-html-policy');const schema=require('../../scripts/editor-contract/block-schema');const {parseDocument}=require('htmlparser2');
test('new block metadata has the same strict validation for browser and server',()=>{
  const input='<div class="wiki-callout custom" data-callout="custom" data-color="#ffffff" data-icon="fa-lightbulb"><details class="wiki-spoiler" data-open="true"><summary>Details</summary><div class="spoiler-body"><section class="wiki-api-section"><h2 id="wiki-h-cafe">Café</h2><div class="wiki-code-file" data-language="yaml" data-filename="config.yaml" data-collapsed="auto" data-wrap="false" data-line-numbers="true" data-highlight="2-5,8"><pre><code>key: value</code></pre></div></section></div></details></div>';
  const html=sanitize(input,policy);for(const name of['data-callout','data-color','data-icon','data-open','data-language','data-filename','data-collapsed','data-wrap','data-line-numbers','data-highlight'])assert.ok(html.includes(name+'='),name);
  assert.match(html,/<section class="wiki-api-section">/);assert.match(html,/id="wiki-h-cafe"/);assert.match(html,/open/);
  const malicious=sanitize('<div id="location" data-color="#fff; background:url(https://evil.invalid)" data-icon="fa-star&quot; onmouseover=&quot;alert(1)" data-columns="999" data-base-url="https://example.com@evil.invalid" data-highlight="1-999999999999999999999" data-filename="../../secret"><h2 id="document">Title</h2></div>',policy);
  assert.doesNotMatch(malicious,/id=|data-color|data-icon|data-columns|data-base-url|data-highlight|data-filename|onmouseover/);
});
test('code download names and copied diff text never include paths or UI numbers',()=>{
  assert.equal(schema.filename('../../private/change.diff','diff'),'change.diff');assert.equal(schema.filename('..\\..\\change.diff','diff'),'change.diff');assert.equal(schema.filename('','python'),'code.py');
  assert.equal(schema.codeText('+added\n-removed\n unchanged','diff'),'added\nremoved\n unchanged');assert.equal(schema.codeText('a + b','javascript'),'a + b');
  assert.deepEqual([...schema.highlightedLines('3-5,8',20)],[3,4,5,8]);assert.equal(schema.highlightedLines('1-999999999999999999',100).size,0);
});
test('nested marked notes remain absent inside every mandatory block',()=>{
  const html=sanitize('<details class="wiki-api" data-method="GET" data-path="/items"><summary>Public</summary><div class="wiki-api-body"><div class="hint" data-callout="custom"><div data-internal="true"><h2 id="wiki-h-secret">PRIVATE_MARKER</h2><a href="https://example.com">PRIVATE_LINK</a></div><p>Visible</p></div></div></details>',policy);
  assert.doesNotMatch(html,/PRIVATE_|wiki-h-secret/);assert.match(html,/Visible/);
});
test('deep nested imported HTML has a bounded output depth',()=>{
  const html=sanitize('<div>'.repeat(150)+'Text'+'</div>'.repeat(150),policy);let maximum=0;const walk=(node,depth)=>{maximum=Math.max(maximum,depth);for(const child of node.children||[])walk(child,depth+1);};walk(parseDocument(html),0);assert.ok(maximum<=51);
});
test('published editor blocks keep bounded structured data and omit private notes', () => {
  const { cleanContent } = require('../../scripts/editor-content');
  const make = value => '<div data-tx-block="' + JSON.stringify(value).replaceAll('"','&quot;') + '">Body</div>';
  assert.match(cleanContent(make(['Callout success', {Contenido:'Public'}])), /data-tx-block/);
  assert.doesNotMatch(cleanContent(make(['Nota interna de bloque', {Contenido:'Hidden'}])), /Hidden|Body/);
  assert.match(cleanContent(make(['Nota interna de bloque', {Contenido:'Hidden'}]), {internalNotes:true}), /data-internal="true"/);
  assert.doesNotMatch(cleanContent(make(['Callout success', {Contenido:42}])), /data-tx-block/);
});
test('link cards reject ambiguous URLs, credentials and protocol-relative destinations',()=>{
  for(const value of['//evil.invalid','  //evil.invalid','/\\evil.invalid','https:evil.invalid','https://user:password@evil.invalid','javascript:alert(1)','data:text/html,x']){assert.equal(schema.safeHref(value),false,value);assert.doesNotMatch(sanitize('<a href="'+value+'" target="_blank">Link</a>',policy),/href=/);}
  for(const value of['https://example.com/docs','/home#section','mailto:help@example.com','#wiki-h-guide'])assert.equal(schema.safeHref(value),true,value);
});
