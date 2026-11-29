'use strict';
const dns = require('node:dns').promises,
  http = require('node:http'),
  https = require('node:https'),
  ipaddr = require('ipaddr.js');
function publicAddress(value) {
  try {
    let address = ipaddr.parse(value);
    if (address.kind() === 'ipv6' && address.isIPv4MappedAddress()) address = address.toIPv4Address();
    return address.range() === 'unicast';
  } catch {
    return false;
  }
}
function targetUrl(value) {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !['80', '443'].includes(url.port)) ||
    url.hostname.includes('%') ||
    url.hostname.endsWith('.') ||
    url.href.length > 2048
  )
    throw Error('Unsupported link.');
  return url;
}
async function resolvePublic(url, lookup = dns.lookup) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let timeout;
  try {
    const records = await Promise.race([
      lookup(host, { all: true, verbatim: true }),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('DNS timeout.')), 2500);
      }),
    ]);
    if (!records.length || records.some((record) => !publicAddress(record.address)))
      throw Error('Private or reserved network.');
    return records[0];
  } finally {
    clearTimeout(timeout);
  }
}
// Bound work across requests as well as within one batch. A busy checker
// returns "unchecked" rather than accumulating an unbounded network queue.
let activeChecks = 0;
const checksByHost = new Map();
const connectionsByHost = new Map();
async function checkExternalLink(value, options = {}) {
  let host;
  try {
    host = targetUrl(value).hostname;
  } catch {
    return { state: 'unchecked' };
  }
  if (activeChecks >= 8 || (checksByHost.get(host) || 0) >= 2) return { state: 'unchecked' };
  activeChecks++;
  checksByHost.set(host, (checksByHost.get(host) || 0) + 1);
  try {
    return await performExternalCheck(value, options);
  } finally {
    activeChecks--;
    const remaining = checksByHost.get(host) - 1;
    if (remaining) checksByHost.set(host, remaining);
    else checksByHost.delete(host);
  }
}
async function performExternalCheck(value, { lookup = dns.lookup, request, redirects = 3 } = {}) {
  try {
    let url = targetUrl(value);
    for (let hop = 0; hop <= redirects; hop++) {
      const host = url.hostname;
      if ((connectionsByHost.get(host) || 0) >= 2) return { state: 'unchecked' };
      connectionsByHost.set(host, (connectionsByHost.get(host) || 0) + 1);
      let result;
      try {
        const address = await resolvePublic(url, lookup);
        result = await new Promise((resolve, reject) => {
          const send = request || (url.protocol === 'https:' ? https.request : http.request);
          const req = send(
            url,
            {
              method: 'HEAD',
              timeout: 3000,
              agent: false,
              headers: { 'User-Agent': 'TxWiki-LinkChecker/1', Accept: '*/*' },
              lookup: (_host, _options, callback) => {
                if (_options?.all) callback(null, [address]);
                else callback(null, address.address, address.family);
              },
            },
            (response) => {
              const status = response.statusCode;
              const location = response.headers.location;
              response.destroy();
              resolve({ status, location });
            },
          );
          req.on('timeout', () => req.destroy(Error('Request timeout.')));
          req.on('error', reject);
          req.end();
        });
      } finally {
        const remaining = connectionsByHost.get(host) - 1;
        if (remaining) connectionsByHost.set(host, remaining);
        else connectionsByHost.delete(host);
      }
      if ([301, 302, 303, 307, 308].includes(result.status) && result.location) {
        if (hop === redirects) return { state: 'unchecked' };
        url = targetUrl(new URL(result.location, url).href);
        continue;
      }
      return {
        state:
          result.status >= 200 && result.status < 400
            ? 'ok'
            : result.status === 404 || result.status === 410
              ? 'broken'
              : 'unchecked',
        status: result.status,
      };
    }
  } catch {
    return { state: 'unchecked' };
  }
}
module.exports = { publicAddress, targetUrl, resolvePublic, checkExternalLink };
