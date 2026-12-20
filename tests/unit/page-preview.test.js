'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const express = require('express');
const sanitizeHtml = require('sanitize-html');
const { editorPermissions } = require('../../scripts/editor-routes');

test('preview requires page editing permission, filters active HTML and does not save a draft', async () => {
  const source = fs.readFileSync('server.js', 'utf8').replace(/\r\n/g, '\n'), context = {};
  context.policy = require('../../scripts/page-html-policy.js');
  const app = express(); app.use(express.json({ limit: '3mb' }));
  const start = source.indexOf("app.post('/api/admin/pages/preview'"), end = source.indexOf("\napp.put('/api/admin/pages/:slug'", start);
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(source.slice(start, end), { app, Buffer, editorPermissions,
    auth: (req, res, next) => req.get('x-test-role') ? next() : res.sendStatus(401),
    requirePermission: permission => { assert.equal(permission, 'pages.create_edit'); return (req, res, next) => req.get('x-test-role') === 'editor' ? next() : res.sendStatus(403); },
    clean: html => sanitizeHtml(html, context.policy),
    editorContent: require('../../scripts/editor-content'), editorCapabilities: async req => ({internalNotes:req.get('x-test-role')==='admin'}),
    requireAnyPermission: permissions => (req, res, next) => {
      const role = req.get('x-test-role');
      const permission = { editor: 'pages.create_edit', maintenance: 'settings.identity', navigation: 'header_links.create_edit' }[role];
      return role === 'admin' || permissions.includes(permission) ? next() : res.sendStatus(403);
    },
  });
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  const url = `http://127.0.0.1:${server.address().port}/api/admin/pages/preview`;
  const request = (body, role) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(role ? { 'x-test-role': role } : {}) }, body: JSON.stringify(body) });
  try {
    assert.equal((await request({ html: '<h1>Title</h1>' })).status, 401);
    assert.equal((await request({ html: '<h1>Title</h1>' }, 'reader')).status, 403);
    for (const role of ['maintenance', 'navigation'])
      assert.equal((await request({ html: '<h1>Title</h1>' }, role)).status, 200);
    assert.equal((await request({ html: {} }, 'editor')).status, 400);
    assert.equal((await request({ html: 'a'.repeat(2 * 1024 * 1024 + 1) }, 'editor')).status, 413);
    const response = await request({ html: '<h1>Title</h1><script>parent.attack()</script><img src="/media/abcdefghijklmnop.webp" onerror="parent.attack()"><a href="javascript:parent.attack()">Link</a><meta http-equiv="refresh" content="0;url=https://evil.invalid"><style>body{display:none}</style>' }, 'editor');
    assert.equal(response.status, 200);
    const { html } = await response.json();
    assert.match(html, /<h1>Title<\/h1>/); assert.match(html, /src="\/media\//);
    assert.doesNotMatch(html, /<script|onerror|javascript:|<meta|<style|parent\.attack/);
    const marked='<p>Public</p><aside data-internal="true">PRIVATE_PREVIEW</aside>';
    const denied=await(await request({html:marked,showInternalNotes:true},'editor')).json();assert.doesNotMatch(denied.html,/PRIVATE_PREVIEW/);
    const allowed=await(await request({html:marked,showInternalNotes:true},'admin')).json();assert.match(allowed.html,/PRIVATE_PREVIEW/);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
