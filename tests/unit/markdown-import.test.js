'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const express = require('express');
const sanitizeHtml = require('sanitize-html');
const { importMarkdown, MarkdownImportError, MAX_MARKDOWN_BYTES } = require('../../scripts/markdown-import');
const { describeAdminAction } = require('../../scripts/admin-audit-log');
const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n');
const context = {};
context.policy = require('../../scripts/page-html-policy.js');
const clean = html => sanitizeHtml(html, context.policy);

test('Markdown import preserves headings, rich text, images, links, tables and fenced code', () => {
  const markdown = '# **Getting** `started` & more\n\n## Install\n\n### Configure\n\nText with **bold**, *italic* and [docs](https://example.test/docs).\n\n![Logo](/media/abcdefghijklmnop.webp)\n\n- First\n- Second\n\n1. One\n2. Two\n\n> Note\n\n| Key | Value |\n| --- | --- |\n| a | b |\n\n```js\nconst example = "<script>";\n```';
  const result = importMarkdown(markdown, clean);
  assert.equal(result.title, 'Getting started & more');
  for (const fragment of ['<h1>', '<h2>Install</h2>', '<h3>Configure</h3>', '<strong>bold</strong>', '<em>italic</em>', '<ul>', '<ol>', '<blockquote>', '<table>', 'class="language-js"', '&lt;script&gt;', 'src="/media/abcdefghijklmnop.webp"', 'alt="Logo"', 'href="https://example.test/docs"']) assert.ok(result.html.includes(fragment), fragment);
});

test('Markdown import treats raw HTML as text and blocks executable or local resource links', () => {
  const result = importMarkdown('# Safe\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))\n\n![bad](data:image/svg+xml;base64,PHN2Zz4=)\n\n![file](file:///etc/passwd)\n\n![ok](https://example.test/image.png)', clean);
  assert.doesNotMatch(result.html, /<script|<img[^>]*onerror|(?:href|src)="(?:javascript:|file:|data:)/i);
  assert.match(result.html, /src="https:\/\/example.test\/image.png"/);
});

test('Markdown import rejects empty, binary, oversized and excessively expanded documents', () => {
  for (const value of [null, {}, '', '  \n', '\0binary']) assert.throws(() => importMarkdown(value, clean), MarkdownImportError);
  assert.throws(() => importMarkdown('a'.repeat(MAX_MARKDOWN_BYTES + 1), clean), error => error.status === 413);
  assert.throws(() => importMarkdown('&'.repeat(500000), clean), error => error.status === 413);
  assert.equal(importMarkdown('\uFEFF# UTF-8 ñ', clean).title, 'UTF-8 ñ');
});

test('Markdown conversion endpoint requires authentication and page editing permission, with no page writes', async () => {
  const app = express(); app.use(express.json({ limit: '2mb' }));
  const start = source.indexOf("app.post('/api/admin/pages/import-markdown'");
  const end = source.indexOf("\napp.post('/api/admin/pages/preview'", start);
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(source.slice(start, end), { app, importMarkdown, MarkdownImportError, clean,
    requireAnyPermission:()=> (req,res,next)=>req.get('x-test-role')==='editor'?next():res.sendStatus(403),
    auth: (req, res, next) => req.get('x-test-role') ? next() : res.sendStatus(401),
    requirePermission: permission => { assert.equal(permission, 'pages.create_edit'); return (req, res, next) => req.get('x-test-role') === 'editor' ? next() : res.sendStatus(403); },
  });
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  const url = `http://127.0.0.1:${server.address().port}/api/admin/pages/import-markdown`;
  const request = role => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(role ? { 'x-test-role': role } : {}) }, body: JSON.stringify({ markdown: '# Imported' }) });
  try {
    assert.equal((await request()).status, 401);
    assert.equal((await request('reader')).status, 403);
    const response = await request('editor'); assert.equal(response.status, 200);
    assert.equal((await response.json()).title, 'Imported');
    const action = describeAdminAction('POST', '/api/admin/pages/import-markdown', { markdown: 'private draft content' });
    assert.equal(action.actionKey, 'page.markdown.imported'); assert.equal(action.detail, '');
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
