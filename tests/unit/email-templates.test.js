const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { loginDetails } = require('../../scripts/login-details');

const root = path.join(__dirname, '..', '..');
const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const templates = {
  'register.html': ['username', 'verify_link'],
  'login_success.html': ['username', 'email', 'date', 'hour', 'login_ip', 'login_platform', 'login_device'],
  'password_changed.html': ['username', 'email'],
  'password_reset.html': ['username', 'email', 'reset_link'],
  'temporary_password.html': ['username', 'email', 'temporary_password', 'expires_at'],
  'two_factor_enabled.html': ['username', 'email', 'date', 'hour', 'login_ip', 'login_platform', 'login_device'],
  'two_factor_disabled.html': ['username', 'email', 'date', 'hour', 'login_ip', 'login_platform', 'login_device'],
  'passkey_created.html': ['username', 'email', 'passkey_name', 'date', 'hour', 'login_ip', 'login_platform', 'login_device'],
  'passkey_deleted.html': ['username', 'email', 'passkey_name', 'date', 'hour', 'login_ip', 'login_platform', 'login_device'],
  'email_change_confirmation.html': ['username', 'new_email', 'confirmation_link'],
  'email_change_requested.html': ['username', 'current_email', 'new_email'],
};

function helpers(overrides = {}) {
  const start = source.indexOf('function htmlToPlainText');
  const end = source.indexOf('\nconst auth =', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    fs, path, require, __dirname: root, Intl, Date, loginDetails,
    mailer: {},
    backupTimeZone: 'America/Guayaquil',
    enqueueMail: async () => {},
    query: async () => [{ email: 'person@example.test', username: 'Alice' }],
    console: { warn() {}, error() {} },
    ...overrides,
  };
  vm.runInNewContext(source.slice(start, end) + '\nthis.render = emailTemplate; this.notify = notifySecurityChange; this.reset = notifyPasswordReset; this.toText = htmlToPlainText;', context);
  return context;
}

test('default mail templates are plain text and render their expected variables without HTML escaping', () => {
  const { render } = helpers();
  for (const [name, keys] of Object.entries(templates)) {
    const template = fs.readFileSync(path.join(root, 'emails', name), 'utf8');
    const actual = [...new Set([...template.matchAll(/\{\{([a-z_]+)\}\}/g)].map(match => match[1]))].sort();
    assert.deepEqual(actual, [...keys].sort(), name);
    const values = Object.fromEntries(keys.map(key => [key, `value-${key}<&"'`]));
    const result = render(name, values);
    assert.equal(result.html, undefined, name);
    assert.doesNotMatch(result.text, /\{\{[a-z_]+\}\}/, name);
    assert.doesNotMatch(result.text, /<\/?[a-z][^>]*>/i, name);
    for (const key of keys) assert.ok(result.text.includes(`value-${key}<&"'`), `${name}: ${key}`);
  }
  const result = render('password_changed.html', {
    username: 'Alice', email: '{{date}}@example.test', date: 'TODAY',
  });
  assert.ok(result.text.includes('{{date}}@example.test'));
  assert.throws(() => render('../server.js', {}), /EMAIL_TEMPLATE_INVALID/);
});

test('custom HTML templates render safely and include a plain-text alternative', () => {
  const templateFs = {
    ...fs,
    readFileSync(file, ...args) {
      if (path.basename(file) === 'custom.html') return '<p>Hello {{username}}</p>';
      return fs.readFileSync(file, ...args);
    },
  };
  const { render } = helpers({ fs: templateFs });
  const result = render('custom.html', { username: 'Alice <Admin>' });
  assert.equal(result.html, '<p>Hello Alice &lt;Admin&gt;</p>');
  assert.equal(result.text, 'Hello Alice <Admin>');
});

test('password reset email contains the unmodified reset link and expiry instructions', () => {
  const { render } = helpers();
  const url = 'https://wiki.example.test/reset?token=abc&source=mail';
  const text = render('password_reset.html', {
    username: 'Alice', email: 'person@example.test', reset_link: url,
  }).text;
  assert.ok(text.includes(url));
  assert.match(text, /This link expires in one hour/);
  assert.match(text, /If you did not request this change/);
});

test('legacy queued HTML is converted to readable text and retains links', () => {
  const { toText } = helpers();
  const text = toText('<html><head><style>body{display:none}</style></head><body><p>Confirm &amp; verify</p><p><a href="https://wiki.test/confirm?token=a&amp;source=mail">Confirm email</a></p></body></html>');
  assert.equal(text, 'Confirm & verify\nConfirm email (https://wiki.test/confirm?token=a&source=mail)');
  assert.doesNotMatch(text, /<\/?[a-z][^>]*>/i);
});

test('plain-text mail conversion parses malformed tags and treats escaped markup as text', () => {
  const { toText } = helpers();
  assert.equal(toText('<p>First</p><script>hidden()</script><style>hidden{}</style><p>Last &lt;Admin&gt;</p>'), 'First\nLast <Admin>');
  assert.equal(toText('<p>Visible</p><script>unclosed payload'), 'Visible');
  assert.equal(toText('<p>A<br>B</p><a href="https://wiki.test/?a=1&amp;b=2">Link</a>'), 'A\nB\nLink (https://wiki.test/?a=1&b=2)');
});

test('SMTP transport and queue support plain-text and custom HTML bodies', async () => {
  const mailStart = source.indexOf('const mail = async');
  const mailEnd = source.indexOf('\nconst jobEncryptionKey', mailStart);
  const sent = [];
  const transport = { mailer: { sendMail: async message => sent.push(message) }, smtpConfig: { from: 'wiki@example.test' } };
  vm.runInNewContext(source.slice(mailStart, mailEnd) + '\nthis.send = mail;', transport);
  await transport.send('person@example.test', 'Subject', { text: 'Plain message' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0])), {
    from: 'wiki@example.test', to: 'person@example.test', subject: 'Subject', text: 'Plain message',
  });
  await transport.send('person@example.test', 'Custom', { text: 'Plain alternative', html: '<p>Custom</p>' });
  assert.deepEqual(JSON.parse(JSON.stringify(sent[1])), {
    from: 'wiki@example.test', to: 'person@example.test', subject: 'Custom',
    text: 'Plain alternative', html: '<p>Custom</p>',
  });

  const queueStart = source.indexOf('async function enqueueMail');
  const queueEnd = source.indexOf('\nfunction htmlToPlainText', queueStart);
  const queued = [];
  const queueContext = {
    mailer: {}, pool: {},
    enqueueJob: async (...args) => { queued.push(args); },
  };
  vm.runInNewContext(source.slice(queueStart, queueEnd) + '\nthis.queue = enqueueMail;', queueContext);
  await queueContext.queue('person@example.test', 'Subject', 'Plain message');
  assert.equal(queued[0][0], 'mail');
  assert.deepEqual(JSON.parse(JSON.stringify(queued[0][1])), {
    to: 'person@example.test', subject: 'Subject', text: 'Plain message',
  });
  assert.equal(queued[0][2], null);
  assert.equal(queued[0][3], queueContext.pool);
  await queueContext.queue('person@example.test', 'Custom', {
    text: 'Plain alternative', html: '<p>Custom</p>',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(queued[1][1])), {
    to: 'person@example.test', subject: 'Custom',
    text: 'Plain alternative', html: '<p>Custom</p>',
  });
});

test('security notifications queue account details, and log queue failures without failing the action', async () => {
  const sent = [], errors = [], warnings = [];
  const h = helpers({
    enqueueMail: async (...args) => { sent.push(args); },
    console: { error: (...args) => errors.push(args), warn: (...args) => warnings.push(args) },
  });
  const user = { username: 'Alice', email: 'person@example.test' };
  const req = {
    ip: '192.0.2.9',
    get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  };
  for (const name of ['two_factor_enabled.html', 'two_factor_disabled.html', 'password_changed.html']) {
    assert.equal(await h.notify(user, name, 'Test', name.startsWith('two_factor_') ? req : undefined), true);
    const [recipient, subject, content] = sent.at(-1);
    const text = content.text;
    assert.equal(recipient, user.email);
    assert.equal(subject, 'Test');
    assert.equal(content.html, undefined);
    assert.match(text, /Alice/);
    assert.match(text, /person@example\.test/);
    assert.doesNotMatch(text, /<\/?[a-z][^>]*>/i);
    assert.doesNotMatch(text, /\{\{/);
    if (name.startsWith('two_factor_')) {
      assert.match(text, /192\.0\.2\.9/);
      assert.match(text, /Chrome Windows/);
    }
  }
  for (const name of ['passkey_created.html', 'passkey_deleted.html']) {
    assert.equal(await h.notify(user, name, 'Passkey changed', req, { passkey_name: 'Laptop key' }), true);
    assert.match(sent.at(-1)[2].text, /Passkey: Laptop key/);
    assert.match(sent.at(-1)[2].text, /192\.0\.2\.9/);
  }
  assert.equal(await h.reset(8), true);
  assert.equal(sent.length, 6);
  assert.equal(sent.at(-1)[1], 'Password updated');
  const broken = helpers({
    enqueueMail: async () => { throw Object.assign(new Error('private data'), { code: 'TEST_FAILURE' }); },
    console: { error: (...args) => errors.push(args), warn: (...args) => warnings.push(args) },
  });
  assert.equal(await broken.notify(user, 'two_factor_enabled.html', 'Test'), false);
  assert.equal(errors.at(-1)[1], 'TEST_FAILURE');
  const noMailer = helpers({ mailer: null, console: { error() {}, warn: (...args) => warnings.push(args) } });
  assert.equal(await noMailer.notify(user, 'two_factor_enabled.html', 'Test'), false);
  assert.equal(warnings.length, 1);
});

test('editable SMTP templates render available variables and keep security tokens out of the subject', () => {
  const { validateMessage, renderMessage, messages } = require('../../scripts/email-message-settings');
  const template = validateMessage('password_reset', {
    subject: 'Password reset for {{ username }}',
    html: '<p>Continue as {{username}}</p><a href="{{ reset_link }}">Reset your password</a>',
  });
  const result = renderMessage(template, { username: 'Alice & Bob', reset_link: 'https://wiki.test/reset?token=test' }, html => html.replace(/<[^>]+>/g, ''));
  assert.equal(result.subject, 'Password reset for Alice & Bob');
  assert.match(result.html, /Alice &amp; Bob/);
  assert.ok(result.text.includes('Reset your password'));
  assert.throws(() => validateMessage('password_reset', { ...template, subject: '{{reset_link}}' }), { status: 400 });
  assert.throws(() => validateMessage('password_reset', { ...template, html: '<p>{{unknown}}</p>' }), { status: 400 });
  assert.ok(Object.hasOwn(messages, 'smtp_test'));
});


test('feed notifications have editable templates', () => {
  const { messages, validateMessage, renderMessage } = require('../../scripts/email-message-settings');
  for (const id of ['feed_post', 'feed_reply']) {
    const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../scripts/default-emails', id + '.html'), 'utf8');
    const template = validateMessage(id, { subject: messages[id][0], html });
    const result = renderMessage(template, {
      username: 'reader', actor_name: 'writer', feed_link: 'https://wiki.test/profile/1/posts',
    }, value => value);
    assert.match(result.text, /writer (wrote|replied)/);
    assert.match(result.text, /https:\/\/wiki\.test\/profile\/1\/posts/);
    assert.doesNotMatch(result.text, /\{\{/);
    const withMessage = validateMessage(id, { subject: template.subject, html: '<pre>{{message}}</pre>' });
    const rendered = renderMessage(withMessage, { message: '<b>plain text</b> &\nSecond line' }, value => value);
    assert.equal(rendered.html, '<pre>&lt;b&gt;plain text&lt;/b&gt; &amp;\nSecond line</pre>');
    assert.throws(() => validateMessage(id, { ...template, subject: '{{message}}' }), { status: 400 });
  }
});


test('profile notifications use independent recipient preferences and configured links', async () => {
  const { createProfileNotifier } = require('../../scripts/profile-notifications');
  const sent = [];
  const disabled = new Set();
  let smtp = true;
  const notify = createProfileNotifier({
    getMailer: () => smtp, validEmailAddress: () => true, baseUrl: 'https://wiki.test',
    query: async (sql, args) => {
      assert.deepEqual(args, [5]);
      const key = /p\.(\w+) AS enabled/.exec(sql)[1];
      return [{ email: 'reader@example.test', username: 'reader', enabled: disabled.has(key) ? 0 : 1 }];
    },
    emailTemplate: (name, values) => ({ name, values }),
    enqueueMail: async (...args) => sent.push(args),
  });
  const event = { owner: { user_id: 5 }, actor: { id: 2, username: 'writer' }, message: 'Feed text' };
  await notify('feed_post', event);
  await notify('feed_reply', event);
  await notify('new_follower', event);
  assert.deepEqual(sent.map(([to, subject, body]) => [to, subject, body.name, body.values.feed_link || body.values.profile_link]), [
    ['reader@example.test', 'New post on your feed', 'feed_post.html', 'https://wiki.test/profile/5/posts'],
    ['reader@example.test', 'New reply on your feed', 'feed_reply.html', 'https://wiki.test/profile/5/posts'],
    ['reader@example.test', 'New follower', 'new_follower.html', 'https://wiki.test/profile/5/followers'],
  ]);
  assert.equal(sent[0][2].values.message, 'Feed text');
  assert.match(sent[2][4], /^follow:5:2:\d{4}-\d{2}-\d{2}$/);
  for (const [kind, key] of [['feed_post', 'feed_post_notifications'], ['feed_reply', 'feed_reply_notifications'], ['new_follower', 'follower_notifications']]) {
    disabled.add(key);
    await notify(kind, event);
    assert.equal(sent.length, 3);
    disabled.delete(key);
  }
  await notify('new_follower', { ...event, actor: { id: 5 } });
  smtp = false;
  await notify('feed_post', event);
  assert.equal(sent.length, 3);

  const { validateMessage, renderMessage } = require('../../scripts/email-message-settings');
  const html = require('node:fs').readFileSync('scripts/default-emails/new_follower.html', 'utf8');
  const template = validateMessage('new_follower', { subject: 'New follower', html });
  const result = renderMessage(template, sent[2][2].values, value => value);
  assert.match(result.text, /writer started following you/);
  assert.match(result.text, /https:\/\/wiki\.test\/profile\/5\/followers/);
});
