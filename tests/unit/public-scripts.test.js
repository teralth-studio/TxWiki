const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const express = require('express');
const {
  composeAppScript,
  publicScripts,
  publicStaticOnly,
  sendPublicHtml,
  sendStandaloneUpdaterHtml,
} = require('../../scripts/public-scripts');

function conditionalGet(url, etag) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers: { 'If-None-Match': etag } }, response => {
      response.resume();
      response.on('end', () => resolve(response));
    }).on('error', reject);
  });
}

test('mobile documentation search opens navigation and focuses the search input', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf("$('#mobileDocsSearch').onclick =");
  const end = source.indexOf("\n$('#closeSidebar').onclick", start);
  assert.ok(start >= 0 && end > start);
  const search = {};
  const sidebar = { clickCount: 0, click() { this.clickCount++; } };
  const input = { focused: false, focus() { this.focused = true; } };
  const elements = { '#mobileDocsSearch': search, '#openSidebar': sidebar, '#searchInput': input };
  vm.runInNewContext(source.slice(start, end), { $: selector => elements[selector] });
  search.onclick();
  assert.equal(sidebar.clickCount, 1);
  assert.equal(input.focused, true);
});

test('application bundle initializes the updates module before the app code', () => {
  const updatesSource = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('admin-updates.js')), 'utf8');
  const bundle = composeAppScript('window.appSawUpdates = typeof window.TeralthAdminUpdates.render;', updatesSource);
  const context = { window: {} };
  vm.runInNewContext(bundle, context);
  assert.equal(context.window.appSawUpdates, 'function');
});

test('theme bootstrap runs from a local external script before JavaScript modules', () => {
  const { publicFile } = require('../../scripts/project-layout');
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const source = fs.readFileSync(publicFile('wiki-build/wiki-theme.js'), 'utf8');
  assert.match(html, /<script src="\/wiki-theme\.js"><\/script>/);
  assert.ok(html.indexOf('/wiki-theme.js') < html.indexOf('type="module"'));
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/i);
  const modes = [];
  for (const mode of ['light', 'dark']) vm.runInNewContext(source, {
    localStorage: { getItem: key => key === 'wiki-theme' ? mode : null },
    document: { documentElement: { classList: { toggle: (name, on) => modes.push([name, on]) } } },
  });
  assert.deepEqual(modes, [['dark', false], ['dark', true]]);
});

test('fingerprinted public frontend is served unchanged as an immutable module', async t => {
  const { publicFile } = require('../../scripts/project-layout');
  const html = fs.readFileSync(publicFile('index.html'), 'utf8');
  const url = html.match(/src="(\/wiki-assets\/index-[\w-]+\.js)"/)?.[1];
  assert.ok(url);
  const app = express();
  app.use(publicScripts);
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /javascript/);
  assert.match(response.headers.get('cache-control'), /immutable/);
  assert.equal(await response.text(), fs.readFileSync(publicFile('wiki-build' + url), 'utf8'));
});

test('served obfuscated app bundle leaves the admin updates renderer lazy-loaded', async () => {
  const app = express();
  app.use(publicScripts);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });

  test('standalone updater uses its own page shell and the existing update assets', async () => {
    const app = express();
    app.get('/admin/updates/progress', sendStandaloneUpdaterHtml());
    const server = await new Promise(resolve => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/admin/updates/progress`);
      const body = await response.text();
      assert.equal(response.status, 200);
      assert.match(body, /id="updateApp"/);
      assert.match(body, /src="\/admin-updates-[a-f0-9]{16}\.js"/);
      assert.match(body, /href="\/updater-page-[a-f0-9]{16}\.css"/);
      assert.match(body, /href="\/styles-[a-f0-9]{16}\.css"/);
      assert.match(body, /href="\/vendor\/flyonui\/flyonui-[a-f0-9]{16}\.css"/);
      assert.match(body, /href="\/assets\/dist\/css\/tx-react-toastify-[a-f0-9]{16}\.css"/);
      assert.match(body, /src="\/vendor\/react-toastify\/react-toastify\.min-[a-f0-9]{16}\.js"/);
      assert.match(body, /src="\/notifications-[a-f0-9]{16}\.js"/);
      assert.match(body, /src="\/pagination-[a-f0-9]{16}\.js"/);
      assert.doesNotMatch(body, /legacy-shell\.js/);
      assert.doesNotMatch(body, /id="adminNavigation"/);
      assert.doesNotMatch(body, /id="maintenanceTitle"/);
    } finally {
      await new Promise((resolve, reject) =>
        server.close(error => error ? reject(error) : resolve()),
      );
    }
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/legacy-app.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /javascript/);
    const context = {
      window: {},
      document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } },
      localStorage: { getItem() { return 'en'; } },
      location: { pathname: '/', search: '', hash: '', origin: 'http://127.0.0.1' },
      navigator: {},
      history: { pushState() {}, replaceState() {} },
      fetch() { return Promise.resolve({ ok: true, json: async () => ({}) }); },
      URL,
      URLSearchParams,
      console,
      setTimeout,
      clearTimeout,
      Promise,
      Map,
      Set,
      FormData,
      XMLHttpRequest: function () {},
    };
    try {
      vm.runInNewContext(await response.text(), context, { timeout: 5000 });
    } catch {
      // The app expects the full browser DOM; the update module is initialized before app startup.
    }
    assert.equal(typeof context.window.TeralthAdminUpdates?.render, 'undefined');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('support card visibility follows the persisted site setting', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function renderSupportCard()');
  const end = source.indexOf('\nfunction ', start + 1);
  assert.ok(start >= 0 && end > start);
  const elements = Object.fromEntries(
    ['#supportCard', '#supportTitle', '#supportDescription', '#supportLink', '#supportLinkText']
      .map(selector => [selector, { style: {}, textContent: '' }]),
  );
  const context = {
    state: { config: { site: { supportUrl: '' } }, lang: 'en', translations: {} },
    $: selector => elements[selector],
    setSupportCardAppearance() {},
    location: { origin: 'https://wiki.example.test' },
    URL,
  };
  vm.runInNewContext(source.slice(start, end), context);
  context.renderSupportCard();
  assert.equal(elements['#supportCard'].hidden, false);
  context.state.config.site.support = { enabled: false };
  context.renderSupportCard();
  assert.equal(elements['#supportCard'].hidden, true);
  context.state.config.site.support.enabled = true;
  context.renderSupportCard();
  assert.equal(elements['#supportCard'].hidden, false);
});

test('fatal error message includes a sanitized code in brackets', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function showCouldNotStart(');
  const end = source.indexOf('\nfunction isUserError(', start);
  assert.ok(start >= 0 && end > start);
  const makeElement = () => ({
    children: [],
    setAttribute() {},
    append(...children) { this.children.push(...children); },
  });
  const body = makeElement();
  const context = {
    document: {
      body,
      getElementById() { return null; },
      createElement: makeElement,
    },
    reportClientError() {},
    t(es, en) { return en; },
  };
  vm.runInNewContext(source.slice(start, end) + '\nshowCouldNotStart({ code: "TEST_FAILURE" });', context);
  const [status, title, text, back] = body.children[0].children[0].children;
  assert.equal(status.textContent, '500');
  assert.equal(back.href, '/');
  assert.equal(title.textContent, '[TEST_FAILURE] An error ocurred');
  assert.equal(text.textContent, 'If you are the server administrator, please check the console');
});

test('form errors use localized notifications while internal errors use the fatal screen', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function isUserError(');
  const end = source.indexOf('\nasync function confirmUnsaved(', start);
  assert.ok(start >= 0 && end > start);
  const notices = [], fatal = [];
  const context = {
    localizedMessage: message => `translated: ${message}`,
    showCouldNotStart: error => fatal.push(error),
    notify: notice => notices.push(notice),
  };
  vm.runInNewContext(source.slice(start, end), context);
  context.showError(null, context.validationError('Complete the CAPTCHA verification.'));
  assert.equal(notices[0].title, 'Complete the CAPTCHA verification.');
  assert.equal(notices[0].icon, 'error');
  assert.equal(fatal.length, 0);
  context.showError(null, Object.assign(new Error('Invalid credentials'), { status: 401 }));
  assert.equal(notices[1].title, 'translated: Invalid credentials');
  context.showError(null, new Error('Internal failure'));
  assert.equal(fatal.length, 1);
});

test('image uploads handle JSON, proxy errors and malformed successful responses', async () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function responseError(');
  const end = source.indexOf('\nfunction userErrorText(', start);
  assert.ok(start >= 0 && end > start);
  const context = {};
  vm.runInNewContext(source.slice(start, end), context);
  const response = (body, status) => new Response(body, {
    status, headers: { 'Content-Type': 'application/json' },
  });
  const valid = await context.imageUploadResponse(response(
    JSON.stringify({ url: '/media/abcdefghijklmnop.webp', mime: 'image/webp', alt: 'sample' }), 201,
  ));
  assert.equal(valid.url, '/media/abcdefghijklmnop.webp');
  await assert.rejects(context.imageUploadResponse(response('<html>too large</html>', 413)), error =>
    error.status === 413 && error.message === 'Image upload failed (HTTP 413).');
  await assert.rejects(context.imageUploadResponse(response(
    JSON.stringify({ error: 'El archivo no puede pesar más de 5 MB.' }), 413,
  )), error => error.status === 413 && error.message === 'El archivo no puede pesar más de 5 MB.');
  await assert.rejects(context.imageUploadResponse(response('', 502)), error =>
    error.status === 502 && error.message === 'Image upload failed (HTTP 502).');
  for (const body of ['<html>invalid</html>', '{}', '{"url":"https://example.test/a.webp"}']) {
    await assert.rejects(context.imageUploadResponse(response(body, 200)), error =>
      error.code === 'IMAGE_UPLOAD_RESPONSE_INVALID');
  }
  const localizeStart = source.indexOf('function localizedMessage(');
  const localizeEnd = source.indexOf('\nfunction showCouldNotStart(', localizeStart);
  assert.ok(localizeStart >= 0 && localizeEnd > localizeStart);
  const localization = { state: { lang: 'en' } };
  vm.runInNewContext(source.slice(localizeStart, localizeEnd), localization);
  assert.match(localization.localizedMessage('Image upload failed (HTTP 413).'), /server or proxy size limit/);
  localization.state.lang = 'es';
  assert.match(localization.localizedMessage('Image upload failed (HTTP 413).'), /límite de tamaño del servidor o del proxy/);
  assert.equal(localization.localizedMessage('El archivo no puede pesar más de 12 MB.'), 'El archivo no puede pesar más de 12 MB.');
  localization.state.lang = 'en';
  assert.equal(localization.localizedMessage('El archivo no puede pesar más de 12 MB.'), 'The file must be 12 MB or smaller.');
});

test('registration confirmation translates as a success message in every supported language', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function localizedMessage(');
  const end = source.indexOf('\nfunction showCouldNotStart(', start);
  assert.ok(start >= 0 && end > start);
  const message = 'Si los datos son válidos, recibirás un correo para confirmar tu cuenta.';
  const key = 'If the details are valid, you will receive an email to confirm your account.';
  for (const locale of ['en', 'es', 'de', 'fr', 'pt-BR']) {
    const translations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'languages', `language_${locale}.json`), 'utf8'));
    assert.ok(translations[key]);
    const context = { state: { lang: locale, translations } };
    vm.runInNewContext(source.slice(start, end), context);
    assert.equal(context.localizedMessage(message), locale === 'es' ? message : translations[key]);
  }
});

test('admin upload requests leave multipart content type to the browser', async () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('async function api(path, options = {})');
  const end = source.indexOf('\nfunction localizedMessage(', start);
  assert.ok(start >= 0 && end > start);
  const form = new FormData();
  form.append('package', new Blob(['zip']), 'update.zip');
  let captured;
  const context = {
    document: { activeElement: null },
    FormData,
    form,
    state: { space: 'main', csrf: 'token' },
    beginButtonLoading: () => () => {},
    request: async (url, options) => {
      captured = { url, options };
      return new Response('{}', { status: 200 });
    },
  };
  await vm.runInNewContext(source.slice(start, end) + "\napi('/api/admin/updates', { method: 'POST', body: form });", context);
  assert.equal(captured.url, '/api/admin/updates');
  assert.equal(captured.options.headers['X-CSRF-Token'], 'token');
  assert.equal(Object.hasOwn(captured.options.headers, 'Content-Type'), false);
  assert.equal(captured.options.body, form);
});

test('update admin page validates the selected package before requesting installation', async () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('admin-updates.js')), 'utf8');
  let submit;
  const file = new File(['zip'], 'release.zip');
  const button = { disabled: false };
  const uploaded = [];
  const sequence = [];
  const elements = new Map();
  const makeElement = () => ({
    disabled: false,
    className: '',
    innerHTML: '',
    replaceChildren() {},
    textContent: '',
    style: {},
    attributes: {},
    classList: { add() {}, remove() {}, toggle() {} },
    firstElementChild: { style: {} },
    addEventListener() {},
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name]; },
    querySelector() { return { textContent: '' }; },
  });
  const getElement = (selector) => {
    if (!elements.has(selector)) elements.set(selector, makeElement());
    return elements.get(selector);
  };
  const progressBar = {
    attributes: {},
    firstElementChild: { style: {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    getAttribute(name) { return this.attributes[name]; },
  };
  const progress = {
    hidden: true,
    classList: { toggle() {}, contains() { return false; } },
  };
  const progressStage = { textContent: '' };
  const progressPercent = { textContent: '' };
  const errorBox = { hidden: true, textContent: '' };
  class MockRequest {
    constructor() {
      this.upload = { addEventListener() {} };
      this.headers = {};
      this.listeners = {};
      this.status = 202;
      this.responseText = '{"ok":true,"token":"validated-token","version":"1.0.1"}';
    }
    open(method, url) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name, value) {
      this.headers[name] = value;
    }
    addEventListener(name, callback) {
      this.listeners[name] = callback;
    }
    send(body) {
      uploaded.push({ method: this.method, url: this.url, headers: this.headers, body });
      sequence.push('validate');
      this.listeners.load();
    }
  }
  const root = {
    innerHTML: '',
    querySelector(selector) {
      if (selector === '#siteUpdateForm') return { addEventListener: (event, handler) => (submit = handler) };
      if (selector === '#siteUpdateFile') return { files: [file] };
      if (selector === '#applySiteUpdate') return button;
      if (selector === '#updateValidation') return progress;
      if (selector === '#updateValidationStage') return progressStage;
      if (selector === '#updateValidationPercent') return progressPercent;
      if (selector === '#updateValidationBar') return progressBar;
      if (selector === '.update-validation-error') return errorBox;
      if (selector.startsWith('[data-update-phase=')) return {
        classList: { toggle() {} },
        querySelector(innerSelector) {
          if (innerSelector === 'small') return { textContent: '' };
          return { setAttribute() {}, firstElementChild: { style: { setProperty() {} } } };
        },
      };
      return getElement(selector);
    },
  };
  const requests = [];
  const alerts = [];
  const context = {
    document: { body: { contains: () => false }, querySelector: () => ({}) },
    TxPagination: { render(container, page, total, attribute) { container.innerHTML = `${attribute}:${page}/${total}`; } },
    window: {
      TxDialog: { fire: async (alert) => (alerts.push(alert), { isConfirmed: true }) },
      setTimeout,
    },
    XMLHttpRequest: MockRequest,
    FormData,
  };
  vm.runInNewContext(source, context);
  await context.window.TeralthAdminUpdates.render(root, {
    api: async (url, options) => {
      requests.push([url, options]);
      if (url === '/api/admin/updates/validation-progress')
        return { active: false, progress: 0, stage: 'idle' };
      if (url === '/api/admin/updates/latest')
        return {
          currentVersion: '1.0.0',
          latestVersion: '1.0.0',
          available: false,
          versionsBehind: 0,
          assetAvailable: true,
        };
      if (url === '/api/admin/updates/install') {
        sequence.push('install');
        return { ok: true };
      }
      return { configured: true, currentVersion: '1.0.0', updates: [] };
    },
    t: (spanish, english) => english,
    esc: (value) => String(value),
    showError: (_target, error) => { throw error; },
    csrf: 'csrf-token',
  });
  assert.match(root.innerHTML, /Update/);
  assert.match(root.innerHTML, /1\.0\.0/);
  assert.match(root.innerHTML, /id="updateValidation"/);
  assert.doesNotMatch(root.innerHTML, /updateValidationNote/);
  await submit({ preventDefault() {} });
  assert.equal(uploaded[0].url, '/api/admin/updates/validate');
  assert.equal(uploaded[0].method, 'POST');
  assert.equal(uploaded[0].headers['X-CSRF-Token'], 'csrf-token');
  assert.equal(uploaded[0].body.get('package').name, file.name);
  const install = requests.find(([url]) => url === '/api/admin/updates/install');
  assert.deepEqual(JSON.parse(install[1].body), { token: 'validated-token' });
  assert.deepEqual(sequence, ['validate', 'install']);
  assert.equal(progress.hidden, false);
  assert.equal(progressPercent.textContent, '45%');
  assert.equal(progressStage.textContent, 'Verification complete. Starting installation…');
  assert.equal(button.disabled, true);
  assert.equal(alerts.length, 1);
});

test('password change messages describe the outcome without internal delivery details', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function passwordChangeNotificationText(');
  const end = source.indexOf('\nconst captchaScriptLoads', start);
  assert.ok(start >= 0 && end > start);
  const context = { t: (es, en) => en };
  vm.runInNewContext(source.slice(start, end), context);
  assert.equal(context.passwordChangeNotificationText(true), '');
  assert.equal(context.passwordChangeNotificationText(false), 'The password was saved, but the email could not be sent.');
  assert.doesNotMatch(source, /The security notice was queued for delivery/);
  for (const locale of ['en', 'es', 'de', 'fr', 'pt-BR']) {
    const translations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'languages', `language_${locale}.json`), 'utf8'));
    assert.ok(translations['The password was saved, but the email could not be sent.']);
    assert.ok(translations['Verification email requested']);
  }
});

test('verification and resend use the server-issued pending session', () => {
  const source = fs.readFileSync('custom/templates/default/src/components/auth/screens.tsx', 'utf8');
  const flow = source.slice(source.indexOf('export function VerifyScreen'), source.indexOf('export function ResetScreen'));
  assert.match(flow, /pendingVerification\?\.email/);
  assert.match(flow, /resendVerification\(\{ body:/);
  assert.match(flow, /captchaToken: await captcha\.getToken\("verify"\)/);
  assert.match(flow, /confirmEmail\(emailChange, \{ body:/);
  assert.doesNotMatch(flow, /dangerouslySetInnerHTML|\.example|setTimeout/);
});

test('notification adapter sends one localized title and status to the toast bridge', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function notify(');
  const end = source.indexOf('\nfunction setNotice(', start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = { window: { TxNotify: { show: (message, type) => { calls.push({ message, type }); } } } };
  vm.runInNewContext(source.slice(start, end), context);
  context.notify({ icon: 'success', title: 'Saved', text: 'Changes applied' });
  context.notify({ icon: 'error', title: 'Could not save' });
  context.notify({ icon: 'warning', title: 'Check the file' });
  assert.deepEqual(calls, [
    { message: 'Saved — Changes applied', type: 'success' },
    { message: 'Could not save', type: 'error' },
    { message: 'Check the file', type: 'warning' },
  ]);
});

test('React-Toastify notification bridge uses its runtime and validates messages', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('notifications.js')), 'utf8');
  const calls = [], rendered = [], closeButtons = [{ setAttribute(name, value) { this[name] = value; } }];
  const rootElement = { id: '', querySelectorAll: () => closeButtons };
  const toast = Object.fromEntries(['success', 'error', 'info', 'warning'].map(type => [
    type,
    (...args) => { calls.push({ type, args }); return `${type}-id`; },
  ]));
  const ToastContainer = function ToastContainer() {};
  const observers = [];
  const context = {
    window: { TxReactToastify: {
      React: { createElement: (type, props) => ({ type, props }) },
      createRoot: () => ({ render: element => rendered.push(element) }),
      Slide: function Slide() {},
      ToastContainer,
      toast,
    } },
    document: {
      documentElement: { lang: 'en', dataset: { theme: 'dark' }, classList: { contains: () => false } },
      body: { append(element) { this.root = element; } },
      createElement: () => rootElement,
    },
    MutationObserver: class {
      constructor(callback) { observers.push(callback); }
      observe() {}
    },
  };
  vm.runInNewContext(source, context);
  const dangerous = '<img src=x onerror=alert(1)>';
  assert.equal(rootElement.id, 'tx-react-toastify-root');
  assert.equal(rendered[0].type, ToastContainer);
  assert.equal(rendered[0].props.position, 'bottom-right');
  assert.equal(rendered[0].props.autoClose, 3500);
  assert.equal(rendered[0].props.pauseOnHover, false);
  assert.equal(rendered[0].props.theme, 'colored');
  assert.equal(typeof rendered[0].props.transition, 'function');
  assert.equal(context.window.TxNotify.show(dangerous, 'error'), 'error-id');
  assert.equal(calls[0].type, 'error');
  assert.equal(calls[0].args[0], dangerous);
  assert.equal(calls[0].args[1].autoClose, 3500);
  context.document.documentElement.lang = 'es';
  observers[1]([{ type: 'attributes', attributeName: 'lang' }]);
  observers[0]();
  assert.equal(closeButtons[0]['aria-label'], 'Cerrar notificación');
  assert.throws(() => context.window.TxNotify.show('bad type', 'custom'), /Unsupported notification type/);
  assert.throws(() => context.window.TxNotify.show('  '), /cannot be empty/);
});

test('shared pagination centers accessible previous/next controls and escapes labels', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('pagination.js')), 'utf8');
  class MockElement {
    constructor() { this.classList = { add: name => this.classes.add(name) }; this.classes = new Set(); }
  }
  const context = { window: {}, HTMLElement: MockElement };
  vm.runInNewContext(source, context);
  const container = new MockElement();
  context.window.TxPagination.render(container, 4, 10, 'data-log-page', {
    previous: '<Previous>',
    next: 'Next',
    page: 'Page',
  });
  assert.ok(container.classes.has('tx-pagination'));
  assert.match(container.innerHTML, /aria-label="&lt;Previous&gt;"/);
  assert.match(container.innerHTML, /data-log-page="3"/);
  assert.match(container.innerHTML, /data-log-page="5"/);
  assert.match(container.innerHTML, /aria-current="page"/);
  assert.match(container.innerHTML, /icon-\[tabler--chevron-left\]/);
  assert.match(container.innerHTML, /icon-\[tabler--chevron-right\]/);
  assert.throws(() => context.window.TxPagination.render(container, 0, 0, 'data-log-page', {}), /positive integers/);
});

test('return URLs cannot redirect outside the current origin', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function safeLocalReturn(');
  const end = source.indexOf('\nfunction renderSpaces(', start);
  assert.ok(start >= 0 && end > start);
  const context = { URL, location: { origin: 'https://wiki.example.test' } };
  vm.runInNewContext(source.slice(start, end), context);
  for (const value of [
    '//attacker.example.test/path', 'https://wiki.example.test//attacker.example.test/path',
    'https://attacker.example.test/', '/\\attacker.example.test', 'javascript:alert(1)',
  ]) assert.equal(context.safeLocalReturn(value), '/', value);
  assert.equal(context.safeLocalReturn('/docs?lang=es#section'), '/docs?lang=es#section');
  assert.equal(context.safeLocalReturn('https://wiki.example.test/docs'), '/docs');
});

test('external page redirects require a visible link while same-origin redirects stay automatic', async () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function renderExternalRedirect(');
  const end = source.indexOf('\nasync function loadWiki()', start);
  assert.ok(start >= 0 && end > start);
  async function loadRedirect(url) {
    const article = { innerHTML: '' };
    const reactions = { hidden: false };
    const toc = { hidden: false };
    const state = {
      pages: [{ slug: 'redirect', page_type: 'redirect', redirect_url: url, titles: { en: 'External destination' } }],
      lang: 'en',
      space: 'main',
      config: { site: { name: 'Wiki' }, spaces: [{ slug: 'main', name: 'Wiki' }] },
    };
    const locations = [];
    const context = {
      state,
      location: {
        origin: 'https://wiki.example.test',
        assign: destination => locations.push(destination),
      },
      URL,
      esc: value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
      t: (_spanish, english) => english,
      $: selector => ({ '#article': article, '#reactions': reactions, '#toc': toc })[selector],
      $$: () => [],
      renderPage() {},
      renderExternalRedirect(target) {
        article.innerHTML = `<a href="${target.href}">${target.hostname}</a>`;
        reactions.hidden = true;
        toc.hidden = true;
      },
    };
    vm.runInNewContext(`let pageRequestSequence = 0;\n${source.slice(start, end)}`, context);
    await context.loadPage('redirect');
    return { article, locations, reactions, toc };
  }
  const external = await loadRedirect('https://outside.example/path');
  assert.deepEqual(external.locations, []);
  assert.match(external.article.innerHTML, /outside\.example/);
  assert.equal(external.reactions.hidden, true);
  const internal = await loadRedirect('/docs/next');
  assert.deepEqual(internal.locations, ['https://wiki.example.test/docs/next']);
});

test('table of contents renders nested headings as visible links without dropdown controls', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function buildTocTree(');
  const end = source.indexOf('\nlet tocActiveCleanup', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    window: {},
    t: (es, en) => en,
    esc: value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
  };
  vm.runInNewContext(source.slice(start, end), context);
  for (const prefix of ['section', 'edit-section']) {
    const heads = [
      { tagName: 'H1', textContent: 'Title <one>' },
      { tagName: 'H2', textContent: 'Child' },
      { tagName: 'H3', textContent: 'Grandchild' },
      { tagName: 'H1', textContent: 'Other' },
    ];
    const html = context.buildTocTree(heads, prefix);
    assert.match(html, /Title &lt;one&gt;/);
    assert.match(html, /toc-tree-children/);
    assert.equal((html.match(/data-toc-index=/g) || []).length, 4);
    assert.deepEqual(heads.map(item => item.id), heads.map((_, index) => `${prefix}-${index}`));
    assert.doesNotMatch(html, /data-toc-toggle|<button|hidden|fa-chevron/);
  }
});

test('browser title follows the active page and its available translation', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const pageStart = source.indexOf('function renderPage(');
  const pageEnd = source.indexOf('\nfunction paintReactions(', pageStart);
  const titleStart = source.indexOf('function updateBrowserTitle(');
  const titleEnd = source.indexOf('\nfunction updateBrand(', titleStart);
  assert.ok(pageStart >= 0 && pageEnd > pageStart && titleStart >= 0 && titleEnd > titleStart);
  const article = {
    querySelectorAll: () => [],
    classList: {
      values: new Set(),
      add(name) { this.values.add(name); },
      remove(name) { this.values.delete(name); },
    },
  }, breadcrumbs = {}, reactions = {};
  const context = {
    window: {},
    state: {
      page: { titles: { en: 'Home', es: 'Inicio' }, content: {}, slug: 'home' },
      lang: 'en', space: 'main', config: { site: { pageTitle: 'Example Wiki' }, spaces: [] },
    },
    document: { title: '', querySelector: () => null, body: { classList: { remove() {} } } }, loadingDepth: 0, browserTitle: 'Teralth Wiki',
    $: selector => ({ '#article': article, '#breadcrumbs': breadcrumbs, '#reactions': reactions }[selector]),
    $$: () => [], editorHtmlFromMarkup: () => '', highlightCodeBlock() {}, renderPageTabs() {}, renderLastEdited() {}, renderToc() {},
    publicPageMarkup:()=>'', renderPageNavigation(){},paintReactions() {}, esc: value => value, t: (es, en) => en, requestAnimationFrame: callback => callback(),
  };
  vm.runInNewContext(source.slice(titleStart, titleEnd) + '\n' + source.slice(pageStart, pageEnd), context);
  context.renderPage();
  assert.equal(context.document.title, 'Home • Example Wiki');
  assert.equal(article.classList.values.has('article-enter'), true);
  context.state.lang = 'es';
  context.renderPage();
  assert.equal(context.document.title, 'Inicio • Example Wiki');
  context.state.lang = 'es-MX';
  context.renderPage();
  assert.equal(context.document.title, 'Inicio • Example Wiki');
  context.state.page.titles = {};
  context.renderPage();
  assert.equal(context.document.title, 'home • Example Wiki');
  context.updateBrowserTitle('Admin');
  assert.equal(context.document.title, 'Admin • Example Wiki');
});

test('browser title stays Loading... until all loaders finish and restores the latest title', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const loadingStart = source.indexOf('function showLoading()');
  const loadingEnd = source.indexOf('\nconst esc =', loadingStart);
  const titleStart = source.indexOf('function updateBrowserTitle(');
  const titleEnd = source.indexOf('\nfunction updateBrand(', titleStart);
  assert.ok(loadingStart >= 0 && loadingEnd > loadingStart && titleStart >= 0 && titleEnd > titleStart);
  const loader = { hidden: true };
  const context = {
    loadingDepth: 0, browserTitle: 'Teralth Wiki',
    state: { config: { site: { pageTitle: 'Example Wiki' } } },
    document: { title: 'Home • Example Wiki', querySelector: () => null },
    $: () => loader,
  };
  vm.runInNewContext(source.slice(loadingStart, loadingEnd) + '\n' + source.slice(titleStart, titleEnd), context);
  context.showLoading();
  assert.equal(context.document.title, 'Loading...');
  assert.equal(loader.hidden, false);
  context.showLoading();
  context.updateBrowserTitle('Next page');
  assert.equal(context.document.title, 'Loading...');
  context.hideLoading();
  assert.equal(context.document.title, 'Loading...');
  assert.equal(loader.hidden, false);
  context.hideLoading();
  assert.equal(context.document.title, 'Next page • Example Wiki');
  assert.equal(loader.hidden, true);
  context.showLoading();
  context.hideLoading();
  assert.equal(context.document.title, 'Next page • Example Wiki');
});

test('initial application HTML exposes the configured site title to crawlers', async () => {
  const root = path.join(__dirname, '..', '..');
  const html = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('index.html')), 'utf8');
  const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const start = source.indexOf('const escapeHeadValue =');
  const end = source.indexOf("\napp.get('/robots.txt'", start);
  assert.ok(start >= 0 && end > start);
  let transform;
  vm.runInNewContext(source.slice(start, end), {
    sendPublicHtml: (name, callback) => { transform = callback; },
    query: async () => [{ setting_value: { pageTitle: 'Example Wiki' } }],
    json: value => value, process,
  });
  const { html: result } = await transform(html, { path: '/admin' });
  assert.match(result, /<title>Example Wiki<\/title>/);
  assert.match(result, /<meta name="application-name" content="Example Wiki">/);
  assert.match(result, /<meta property="og:title" content="Example Wiki">/);
});

test('SEO metadata is escaped and canonical URLs follow the requested page', async () => {
    const root = path.join(__dirname, '..', '..');
    const html = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('index.html')), 'utf8');
    const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
    const start = source.indexOf('const escapeHeadValue =');
    const end = source.indexOf("\napp.get('/robots.txt'", start);
    let transform;
    const site = {
      name: 'Site & Wiki',
      pageTitle: 'Legacy title',
      seo: {
        description: 'Useful "docs" <here>', socialTitle: 'Shared & title',
        socialDescription: 'Shared description', socialImage: '/media/abcdefghijklmnop.webp',
        canonicalBase: 'https://example.test/docs', indexable: true,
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
      editorContent:require('../../scripts/editor-content'),json: value => value, safePageContent: () => ({}), process, URL,
    });
    const { html: result } = await transform(html, { path: '/guide' });
    assert.match(result, /name="application-name" content="Site &amp; Wiki"/);
    assert.match(result, /<title>Guide &amp; basics \| Site &amp; Wiki<\/title>/);
    assert.match(result, /property="og:title" content="Guide &amp; basics \| Site &amp; Wiki"/);
    assert.match(result, /name="description" content="Useful &quot;docs&quot; &lt;here&gt;"/);
    assert.match(result, /property="og:image" content="https:\/\/example.test\/media\/abcdefghijklmnop.webp"/);
    assert.match(result, /rel="canonical" href="https:\/\/example.test\/docs\/guide"/);
    const { html: privatePage } = await transform(html, { path: '/admin' });
    assert.match(privatePage, /name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(privatePage, /rel="canonical"/);
    site.seo.indexable = false;
    assert.match((await transform(html, { path: '/' })).html, /name="robots" content="noindex, nofollow"/);
});

test('registered user rows show role by name and localized verification badges', () => {
  const source = fs.readFileSync(require("../../scripts/project-layout").publicFile(path.join('legacy-app.js')), 'utf8');
  const start = source.indexOf('function registeredUserRow(');
  const end = source.indexOf('\nasync function usersTab(', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    esc: value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    t: (es, en) => en,
    can: () => true,
    userAvatarMarkup: () => '<span class="account-initials">US</span>',
  };
  vm.runInNewContext(source.slice(start, end), context);
  const roles = [{ roleKey: 'user', name: 'User', color: '#64748b' }];
  const user = { id: 1, username: '<user>', email: 'user@example.test', role: 'user', verified_at: '2026-01-01' };
  const verified = context.registeredUserRow(user, roles);
  assert.match(verified, /<strong>&lt;user&gt;<\/strong><span class="role-badge"/);
  assert.match(verified, /user-verification-badge is-verified">Verified<\/span>/);
  assert.doesNotMatch(verified, /role-select" data-id="1" disabled/);
  const pending = context.registeredUserRow({ ...user, verified_at: null }, roles);
  assert.match(pending, /user-verification-badge is-pending">Pending<\/span>/);
  assert.match(pending, /role-select" data-id="1" disabled/);
  const primary = context.registeredUserRow({ ...user, isPrimaryAdmin: true }, roles);
  assert.match(primary, /role-select" data-id="1" disabled/);
  for (const locale of ['en', 'es', 'fr', 'de', 'pt-BR']) {
    const translations = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'languages', `language_${locale}.json`), 'utf8'));
    assert.ok(translations.Verified);
    assert.ok(translations.Pending);
  }
});

test('password and registration forms validate fields before using authenticated APIs', () => {
  const source = fs.readFileSync('custom/templates/default/src/components/auth/screens.tsx', 'utf8');
  assert.match(source, /if \(!pw\)[\s\S]*signInWithPassword<SessionResponse>/);
  assert.match(source, /if \(!passwordValid\(f\.pw\)\)/);
  assert.match(source, /if \(f\.pw !== f\.pw2/);
  assert.match(source, /if \(!terms\)/);
  assert.match(source, /await registerAccount(?:<[^>]+>)?\(\{ body:/);
  assert.doesNotMatch(source, /contraseña-demo|sessionState/);
});

test('authentication forms show localized API errors and clear the busy state', () => {
  const source = fs.readFileSync('custom/templates/default/src/components/auth/screens.tsx', 'utf8');
  for (const screen of ['Login', 'Register', 'ChangePassword']) {
    const section = source.split(`export function ${screen}Screen`)[1].split('export function')[0];
    assert.match(section, /catch \(error\) \{ setErr/);
    assert.match(section, /finally \{[^}]*setBusy\(false\)/);
    assert.match(section, /role="alert"/);
  }
});

test('two-factor PIN and recovery inputs verify the real challenge', () => {
  const source = fs.readFileSync('custom/templates/default/src/components/auth/screens.tsx', 'utf8');
  const pin = source.slice(source.indexOf('export function CodeInput'));
  assert.match(pin, /onPaste=\{onPaste\}/);
  assert.match(pin, /inputMode="numeric"/);
  assert.match(pin, /verifySecondFactor<SessionResponse>\(\{ body:/);
  assert.match(pin, /recovery: mode === "backup"/);
  assert.doesNotMatch(pin, /"000000"|setTimeout/);
});

test('forgot and reset consume server-issued tokens and CAPTCHA', () => {
  const source = fs.readFileSync('custom/templates/default/src/components/auth/screens.tsx', 'utf8');
  const flow = source.slice(source.indexOf('export function ResetScreen'), source.indexOf('export function ChangePasswordScreen'));
  for (const operation of ['requestPasswordReset', 'readResetAccount', 'resetPassword'])
    assert.ok(flow.includes(operation + '({ body:'));
  for (const state of ['checking', 'expired', 'new']) assert.ok(flow.includes(`"${state}"`));
  assert.match(flow, /captchaToken: await captcha\.getToken\("reset"\)/);
  assert.match(flow, /captchaToken: await captcha\.getToken\("forgot"\)/);
  assert.doesNotMatch(flow, /setTimeout/);
});

test('CAPTCHA waits for widgets and obtains real tokens', () => {
  const source = fs.readFileSync('custom/templates/default/src/components/auth/captcha.tsx', 'utf8');
  assert.match(source, /client\.ready\(render\)/);
  assert.match(source, /instance\.ready\(resolve\)/);
  assert.match(source, /instance\.execute!\(key/);
  assert.match(source, /callback: \(value: string\)/);
  assert.match(source, /"expired-callback": reset/);
});

test('the production shell allows only compiled assets and keeps installer and panel isolated', async t => {
  const app = express();
  app.use(publicScripts, publicStaticOnly);
  app.get('/verify', sendPublicHtml('index.html'));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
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
  assert.match(admin, /\/legacy-shell-[a-f0-9]{16}\.js/);
  const installer = await (await fetch(origin + '/installer.html')).text();
  assert.match(installer, /\/installer-[a-f0-9]{16}\.js/);
  assert.doesNotMatch(installer, /wiki-assets/);
});
