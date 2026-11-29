const test = require('node:test'),
  assert = require('node:assert/strict'),
  { EventEmitter } = require('node:events');
const { publicAddress, targetUrl, checkExternalLink } = require('../../scripts/editor-link-checker');
test('external link checks reject private, reserved, loopback and mapped addresses', () => {
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
  ])
    assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress('1.1.1.1'), true);
  for (const url of ['file:///etc/passwd', 'https://user:pass@example.com', 'http://example.com:22/'])
    assert.throws(() => targetUrl(url));
});
test('link checks pin DNS and revalidate redirect destinations before connecting', async () => {
  let requests = 0,
    lookups = [];
  const lookup = async (host) => {
    lookups.push(host);
    return [{ address: host === 'private.test' ? '127.0.0.1' : '1.1.1.1', family: 4 }];
  };
  const request = (url, options, callback) => {
    requests++;
    assert.equal(options.method, 'HEAD');
    options.lookup(url.hostname, {}, (_error, ip) => assert.equal(ip, '1.1.1.1'));
    const req = new EventEmitter();
    req.end = () =>
      queueMicrotask(() =>
        callback({ statusCode: 302, headers: { location: 'http://private.test/' }, destroy() {} }),
      );
    return req;
  };
  const result = await checkExternalLink('https://public.test/', { lookup, request });
  assert.deepEqual(result, { state: 'unchecked' });
  assert.equal(requests, 1);
  assert.deepEqual(lookups, ['public.test', 'private.test']);
});

test('link checks bound concurrent work and release capacity after completion', async () => {
  const pending = [];
  const lookup = async () => [{ address: '1.1.1.1', family: 4 }];
  const request = (_url, _options, callback) => {
    const req = new EventEmitter();
    req.end = () => pending.push(() => callback({ statusCode: 200, headers: {}, destroy() {} }));
    return req;
  };
  const running = [
    checkExternalLink('https://same.test/a', { lookup, request }),
    checkExternalLink('https://same.test/b', { lookup, request }),
  ];
  assert.deepEqual(await checkExternalLink('https://same.test/c', { lookup, request }), {
    state: 'unchecked',
  });
  for (let index = 0; index < 6; index++)
    running.push(checkExternalLink('https://host' + index + '.test/', { lookup, request }));
  assert.deepEqual(await checkExternalLink('https://overflow.test/', { lookup, request }), {
    state: 'unchecked',
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pending.length, 8);
  pending.splice(0).forEach((finish) => finish());
  assert.ok((await Promise.all(running)).every((result) => result.state === 'ok'));
  const next = checkExternalLink('https://same.test/again', { lookup, request });
  await new Promise((resolve) => setImmediate(resolve));
  pending.splice(0).forEach((finish) => finish());
  assert.deepEqual(await next, { state: 'ok', status: 200 });
});

test('redirects share the same per-destination concurrency bound', async () => {
  const pending = [];
  const lookup = async () => [{ address: '1.1.1.1', family: 4 }];
  const request = (url, _options, callback) => {
    const req = new EventEmitter();
    req.end = () => {
      if (url.hostname === 'destination.test')
        pending.push(() => callback({ statusCode: 200, headers: {}, destroy() {} }));
      else
        queueMicrotask(() =>
          callback({ statusCode: 302, headers: { location: 'https://destination.test/' }, destroy() {} }),
        );
    };
    return req;
  };
  const checks = [0, 1, 2].map((index) =>
    checkExternalLink('https://start' + index + '.test/', { lookup, request }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pending.length, 2);
  pending.forEach((finish) => finish());
  const results = await Promise.all(checks);
  assert.equal(results.filter((result) => result.state === 'ok').length, 2);
  assert.equal(results.filter((result) => result.state === 'unchecked').length, 1);
});
