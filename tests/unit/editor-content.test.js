'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanContent,
  prepareContent,
  capabilities,
  validFrameUrl,
  frameOrigins,
} = require('../../scripts/editor-content');

test('editor typography preserves bounded sizes and spacing while rejecting active CSS', () => {
  const safe = cleanContent('<p style="line-height:1.5"><span style="font-size:18px">Readable</span></p>');
  assert.match(safe, /line-height:1\.5/);
  assert.match(safe, /font-size:18px/);
  const bad = cleanContent(
    '<p style="line-height:999999"><span style="font-size:expression(alert(1));background-image:url(javascript:alert(1))">Text</span></p>',
  );
  assert.doesNotMatch(bad, /999999|expression|javascript:|background-image/);
});
test('public content removes private subtrees, including malformed wrappers and table cells', () => {
  for (const tag of ['aside', 'span', 'details', 'div', 'td', 'th', 'unknown'])
    for (const value of ['true', 'false', '']) {
      const html = cleanContent(
        '<p>Public</p><' +
          tag +
          ' data-internal="' +
          value +
          '"><b>PRIVATE</b><script>secret()</script></' +
          tag +
          '>',
      );
      assert.match(html, /Public/);
      assert.doesNotMatch(html, /PRIVATE|secret|data-internal/);
    }
});
test('authorised saves keep notes while public and unauthorised reads omit them', () => {
  const value = '<aside data-internal="true"><h2>Private</h2><p>Secret</p></aside><p>Public</p>';
  const saved = prepareContent({}, { en: value }, true);
  assert.match(saved.en, /data-internal="true"/);
  assert.match(saved.en, /Secret/);
  assert.doesNotMatch(cleanContent(saved.en), /Private|Secret/);
  assert.throws(() => prepareContent({}, { en: value }, false), { status: 403 });
});
test('custom block regions keep valid markers and apply the same privacy rules to their contents', () => {
  const html = '<div data-tx-slot="0"><p>Public column</p></div>' +
    '<div data-tx-slot="0:1"><p>Public cell</p><div data-internal="true"><p>Private annotation</p></div></div>' +
    '<div data-tx-slot="invalid"><p>Plain fallback</p></div>';
  const saved = prepareContent({}, { en: html }, true);
  assert.match(saved.en, /Private annotation/);
  const visible = cleanContent(saved.en);
  assert.match(visible, /data-tx-slot="0"/);
  assert.match(visible, /data-tx-slot="0:1"/);
  assert.match(visible, /Plain fallback/);
  assert.doesNotMatch(visible, /Private annotation|data-tx-slot="invalid"/);
  assert.throws(() => prepareContent({}, { en: html }, false), { status: 403 });
});
test('unauthorised editing and language removal preserve protected notes without disclosing them', () => {
  const previous = {
    en: '<section id="wiki-b-guide"><p>Old</p><aside data-internal="true">Secret A</aside><aside data-internal="true">Secret B</aside><h2 id="wiki-h-next">Next</h2></section>',
    es: '<span data-internal="true">Secreto</span>',
  };
  const next = prepareContent(
    previous,
    { en: '<section id="wiki-b-guide"><p>Edited</p><h2 id="wiki-h-next">Next</h2></section>' },
    false,
  );
  assert.match(next.en, /Edited/);
  assert.match(next.en, /Secret A[\s\S]*Secret B/);
  assert.match(next.es, /Secreto/);
  assert.doesNotMatch(cleanContent(next.en), /Secret/);
  const removed = prepareContent(previous, {}, false);
  assert.match(removed.en, /Secret A/);
  assert.doesNotMatch(cleanContent(removed.en), /Secret/);
});
test('private content and frame sanitisation strip executable markup', () => {
  const html = cleanContent(
    '<aside data-internal="true"><img src="x" onerror="alert(1)"></aside><iframe src="https://player.vimeo.com/video/123" srcdoc="<script>x</script>" sandbox="allow-top-navigation"></iframe>',
    { internalNotes: true },
  );
  assert.doesNotMatch(html, /onerror|srcdoc|allow-top-navigation/);
  assert.match(html, /sandbox="allow-scripts allow-same-origin allow-presentation"/);
  assert.match(html, /referrerpolicy="no-referrer"/);
  for (const url of [
    'http://player.vimeo.com/1',
    'https://player.vimeo.com.evil.test/1',
    'https://user:pass@player.vimeo.com/1',
    'https://player.vimeo.com:444/1',
    'javascript:alert(1)',
    '//player.vimeo.com/1',
  ])
    assert.equal(validFrameUrl(url), null, url);
  assert.ok(frameOrigins().includes('https://player.vimeo.com'));
});
test('feature capabilities fail closed and require an allowed role', () => {
  assert.equal(capabilities(null).internalNotes, false);
  assert.equal(capabilities({ role: 'user' }).sourceCode, false);
  assert.equal(capabilities({ role: 'administrator' }).internalNotes, true);
});
test('private markers remain fail closed on authorised saves of unusual tags', () => {
  for (const tag of ['unknown', 'iframe', 'span', 'td']) {
    const saved = cleanContent(
      '<' + tag + ' data-internal="false" src="https://player.vimeo.com/video/123">SECRET</' + tag + '>',
      { internalNotes: true },
    );
    assert.doesNotMatch(cleanContent(saved), /SECRET|player.vimeo/);
  }
});
test('document complexity is bounded before recursive rendering', () => {
  assert.throws(() => cleanContent('<div>'.repeat(1000) + 'x' + '</div>'.repeat(1000)), { status: 413 });
  assert.throws(() => cleanContent('<div data-math="block">' + 'x'.repeat(10001) + '</div>'), {
    status: 413,
  });
  assert.throws(() => cleanContent('<time data-countdown="true">soon</time>'.repeat(51)), { status: 413 });
});
