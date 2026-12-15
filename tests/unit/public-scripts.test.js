const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const express = require('express');
const { publicFile } = require('../../scripts/project-layout');
const {
  publicScripts,
  publicStaticOnly,
  sendPublicHtml,
  sendStandaloneUpdaterHtml,
} = require('../../scripts/public-scripts');

function listen(app, t) {
  return new Promise(resolve => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    t.after(() => new Promise(done => server.close(done)));
  });
}

function conditionalGet(url, etag) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers: { 'If-None-Match': etag } }, response => {
      response.resume();
      response.on('end', () => resolve(response));
    }).on('error', reject);
  });
}

test('theme bootstrap runs from a local external script before JavaScript modules', () => {
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const source = fs.readFileSync(publicFile('wiki-build/wiki-theme.js'), 'utf8');
  assert.match(html, /<script src="\/wiki-theme\.js"><\/script>/);
  assert.ok(html.indexOf('/wiki-theme.js') < html.indexOf('type="module"'));
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/i);
  const modes = [];
  for (const mode of ['light', 'dark']) vm.runInNewContext(source, {
    localStorage: { getItem: key => key === 'txwiki.theme' ? mode : null },
    document: { documentElement: { classList: { toggle: (name, on) => modes.push([name, on]) } } },
  });
  assert.deepEqual(modes, [['dark', false], ['dark', true]]);
});

test('fingerprinted public frontend is served unchanged as an immutable module', async t => {
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const url = html.match(/src="(\/wiki-assets\/index-[\w-]+\.js)"/)?.[1];
  assert.ok(url);
  const app = express();
  app.use(publicScripts);
  const server = await listen(app, t);
  const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /javascript/);
  assert.match(response.headers.get('cache-control'), /immutable/);
  assert.equal(await response.text(), fs.readFileSync(publicFile('wiki-build' + url), 'utf8'));
});

test('fingerprinted public assets support conditional requests', async t => {
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const url = html.match(/src="(\/wiki-assets\/index-[\w-]+\.js)"/)?.[1];
  assert.ok(url);
  const app = express();
  app.use(publicScripts);
  const server = await listen(app, t);
  const address = `http://127.0.0.1:${server.address().port}${url}`;
  const first = await fetch(address);
  assert.equal(first.status, 200);
  const cached = await conditionalGet(address, first.headers.get('etag'));
  assert.equal(cached.statusCode, 304);
});

test('the updater progress route serves the compiled admin panel and retires legacy assets', async t => {
  const app = express();
  app.use(publicScripts, publicStaticOnly);
  app.get('/admin/updates/progress', sendStandaloneUpdaterHtml());
  const server = await listen(app, t);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const response = await fetch(origin + '/admin/updates/progress');
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.match(body, /data-txwiki-surface="admin"/);
  assert.match(body, /src="\/wiki-assets\/index-[\w-]+\.js"/);
  for (const retired of ['/legacy-app.js', '/admin-updates.js', '/updater-page.css'])
    assert.equal((await fetch(origin + retired)).status, 404);
});

test('public HTML transform can set status and updated body', async t => {
  const app = express();
  app.get('/installer', sendPublicHtml('installer.html', html => ({
    html: html.replace('</head>', '<meta name="test-transform" content="ok"></head>'),
    status: 202,
  })));
  const server = await listen(app, t);
  const response = await fetch(`http://127.0.0.1:${server.address().port}/installer`);
  assert.equal(response.status, 202);
  assert.match(await response.text(), /name="test-transform" content="ok"/);
  assert.match(response.headers.get('cache-control'), /no-store/);
});

test('initial application HTML exposes the configured site title to crawlers', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const start = source.indexOf('const escapeHeadValue =');
  const end = source.indexOf("\napp.get('/robots.txt'", start);
  assert.ok(start >= 0 && end > start);
  let transform;
  vm.runInNewContext(source.slice(start, end), {
    sendPublicHtml: (name, callback) => { transform = callback; },
    query: async () => [{ setting_value: { pageTitle: 'Example Wiki' } }],
    json: value => value,
    process,
  });
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const result = await transform(html, { path: '/admin' });
  assert.match(result.html, /<title>Example Wiki<\/title>/);
  assert.match(result.html, /<meta name="application-name" content="Example Wiki">/);
  assert.match(result.html, /<meta property="og:title" content="Example Wiki">/);
});

test('SEO metadata is escaped and canonical URLs follow the requested page', async () => {
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf8');
  const start = source.indexOf('const escapeHeadValue =');
  const end = source.indexOf("\napp.get('/robots.txt'", start);
  assert.ok(start >= 0 && end > start);
  let transform;
  const site = {
    name: 'Site & Wiki',
    pageTitle: 'Legacy title',
    seo: {
      description: 'Useful "docs" <here>',
      socialTitle: 'Shared & title',
      socialDescription: 'Shared description',
      socialImage: '/media/abcdefghijklmnop.webp',
      canonicalBase: 'https://example.test/docs',
      indexable: true,
    },
  };
  vm.runInNewContext(source.slice(start, end), {
    sendPublicHtml: (name, callback) => { transform = callback; },
    query: async sql => {
      if (sql.includes('FROM settings')) return [{ setting_value: site }];
      if (sql.includes('FROM spaces')) return [{ slug: 'main', home_page_slug: 'home' }];
      if (sql.includes('FROM pages')) return [{ page_type: 'content', titles: { en: 'Guide & basics' }, content: {} }];
      throw new Error(`Unexpected query: ${sql}`);
    },
    editorContent: require('../../scripts/editor-content'),
    json: value => value,
    safePageContent: () => ({}),
    process,
    URL,
  });
  const result = await transform(html, { path: '/guide' });
  assert.match(result.html, /name="application-name" content="Site &amp; Wiki"/);
  assert.match(result.html, /<title>Guide &amp; basics \| Site &amp; Wiki<\/title>/);
  assert.match(result.html, /property="og:title" content="Guide &amp; basics \| Site &amp; Wiki"/);
  assert.match(result.html, /name="description" content="Useful &quot;docs&quot; &lt;here&gt;"/);
  assert.match(result.html, /property="og:image" content="https:\/\/example.test\/media\/abcdefghijklmnop.webp"/);
  assert.match(result.html, /rel="canonical" href="https:\/\/example.test\/docs\/guide"/);
  const privatePage = await transform(html, { path: '/admin' });
  assert.match(privatePage.html, /name="robots" content="noindex, nofollow"/);
  assert.doesNotMatch(privatePage.html, /rel="canonical"/);
  site.seo.indexable = false;
  assert.match((await transform(html, { path: '/' })).html, /name="robots" content="noindex, nofollow"/);
});

test('the production shell allows only compiled assets and keeps installer and panel isolated', async t => {
  const app = express();
  app.use(publicScripts, publicStaticOnly);
  app.get(['/verify', '/admin'], sendPublicHtml('index.html'));
  const server = await listen(app, t);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(origin + '/verify');
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(page.headers.get('cache-control'), /no-store/);
  assert.match(html, /src="\/wiki-assets\/index-[\w-]+\.js"/);
  assert.doesNotMatch(html, /legacy-shell|admin-updates|\/src\//);
  const style = html.match(/href="(\/wiki-assets\/[^"]+\.css)"/)?.[1];
  assert.ok(style);
  assert.match(await (await fetch(origin + style)).text(), /\.tx-prose/);
  for (const denied of ['/wiki-assets/', '/wiki-assets/module.js.map', '/wiki-assets/src/api.ts', '/src/client.tsx', '/public/shared/frontend.js', '/authentication.js', '/app.js', '/vendor/unlisted.js'])
    assert.equal((await fetch(origin + denied)).status, 404, denied);
  const admin = await (await fetch(origin + '/admin.html')).text();
  assert.match(admin, /data-txwiki-surface="admin"/);
  assert.match(admin, /src="\/wiki-assets\/index-[\w-]+\.js"/);
  const installer = await (await fetch(origin + '/installer.html')).text();
  assert.match(installer, /src="\/installer\.js"/);
  assert.equal((await fetch(origin + '/installer.js')).status, 200);
  assert.doesNotMatch(installer, /wiki-assets/);
});
