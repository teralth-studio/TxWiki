const crypto = require('node:crypto');
const providers = Object.freeze({
  google: { name: 'Google', authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', user: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid email profile', pkce: true },
  discord: { name: 'Discord', authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token', user: 'https://discord.com/api/users/@me', scope: 'identify email', pkce: false },
  github: { name: 'GitHub', authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token', user: 'https://api.github.com/user', scope: 'read:user user:email', pkce: true },
});
const { targetUrl, resolvePublic } = require('./editor-link-checker');
const https = require('node:https');
const customProvider = value => /^custom-[a-z0-9][a-z0-9-]{0,12}$/.test(value);
const oauthSetting = provider => 'oauth_' + provider;
const customProviderSlug = name => name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 13).replace(/-$/, '');
const customIcons = new Set(['globe', 'shield', 'key', 'book', 'blocks', 'home']);
const logoPath = /^\/media\/[A-Za-z0-9]{16,40}\.png$/;
function providerBrand(config) {
  if (typeof config?.logo === 'string' && logoPath.test(config.logo)) return { logo: config.logo };
  if (customIcons.has(config?.icon)) return { icon: config.icon };
  return {};
}
function normalizeCustomProvider(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const scope = typeof body.scope === 'string' ? body.scope.trim() : '';
  const subjectField = body.subjectField || 'sub', displayField = body.displayField || 'name';
  if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name) || scope.length > 500 ||
      (scope && !/^[a-zA-Z0-9_:. /-]+$/.test(scope)) ||
      [subjectField, displayField].some(field => !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(field)) ||
      !['client_secret_basic', 'client_secret_post'].includes(body.tokenAuth))
    throw Object.assign(new Error('Check the provider name, scopes, identity fields and token authentication.'), { status: 400 });
  const brand = providerBrand(body);
  if ((body.logo && !brand.logo) || (body.icon && !brand.icon) || (body.logo && body.icon))
    throw Object.assign(new Error('Choose a valid logo or icon for the provider.'), { status: 400 });
  try {
    const [authorize, token, user] = ['authorize', 'token', 'user'].map(field => {
      const url = targetUrl(body[field]);
      if (url.protocol !== 'https:' || url.port || url.hash) throw new Error();
      return url.href;
    });
    return { name, scope, subjectField, displayField, authorize, token, user, tokenAuth: body.tokenAuth, pkce: true, ...brand };
  } catch { throw Object.assign(new Error('Enter public HTTPS URLs for authorization, token and user information.'), { status: 400 }); }
}
async function requestCustomJson(value, options) {
  const url = targetUrl(value);
  if (url.protocol !== 'https:' || url.port || url.hash) throw new Error('OAUTH_PROVIDER_URL_INVALID');
  const address = await resolvePublic(url);
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: options.method, headers: options.headers, agent: false,
      signal: AbortSignal.timeout(10000),
      lookup: (_host, opts, callback) => opts.all ? callback(null, [address]) : callback(null, address.address, address.family),
    }, response => {
      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.destroy();
        reject(new Error('OAUTH_PROVIDER_REJECTED'));
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 131072) request.destroy(new Error('OAUTH_PROVIDER_RESPONSE_TOO_LARGE'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
    request.end(options.body?.toString());
  });
}

function createSecretStore(secret) {
  const key = crypto.createHash('sha256').update('txwiki-oauth-v1:').update(secret).digest();
  return {
    encrypt(value) {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return [iv, cipher.getAuthTag(), encrypted].map(buffer => buffer.toString('base64url')).join('.');
    },
    decrypt(value) {
      const parts = String(value).split('.');
      if (parts.length !== 3) throw new Error('OAUTH_SECRET_INVALID');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[0], 'base64url'));
      decipher.setAuthTag(Buffer.from(parts[1], 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(parts[2], 'base64url')), decipher.final()]).toString('utf8');
    },
  };
}
function validateConnection(body, origin, existingSecret) {
  const provider = String(body.provider || ''), clientId = String(body.clientId || '').trim(), secret = String(body.clientSecret || '');
  if ((!Object.hasOwn(providers, provider) && !customProvider(provider)) || !clientId || clientId.length > 255 || /[\x00-\x20\x7f]/.test(clientId) || secret.length > 4096)
    throw Object.assign(new Error('Check the provider, Client ID and Client Secret.'), { status: 400 });
  const expected = new URL(`/auth/oauth/${provider}/callback`, origin);
  let redirect;
  try { redirect = new URL(String(body.redirectUri || expected.href)); }
  catch { throw Object.assign(new Error('Enter a valid callback URL.'), { status: 400 }); }
  if (redirect.href !== expected.href || (redirect.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname)))
    throw Object.assign(new Error('Redirect URI must match the callback URL shown for this site.'), { status: 400 });
  if (!secret && !existingSecret) throw Object.assign(new Error('Client Secret is required.'), { status: 400 });
  return { provider, clientId, secret, redirectUri: redirect.href };
}
async function providerIdentity(provider, connection, code, verifier, secret, fetcher = fetch) {
  const config = Object.hasOwn(providers, provider) ? providers[provider] : connection.customConfig;
  const params = new URLSearchParams({ grant_type: 'authorization_code', client_id: connection.client_id, client_secret: secret, code, redirect_uri: connection.redirect_uri });
  if (config.pkce) params.set('code_verifier', verifier);
  const custom = customProvider(provider);
  const headers = { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' };
  if (custom && config.tokenAuth === 'client_secret_basic') {
    const encode = value => new URLSearchParams({ v: value }).toString().slice(2);
    headers.Authorization = 'Basic ' + Buffer.from(encode(connection.client_id) + ':' + encode(secret)).toString('base64');
    params.delete('client_secret');
    params.delete('client_id');
  }
  const request = async (url, options) => {
    if (custom) return requestCustomJson(url, options);
    const response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('OAUTH_PROVIDER_REJECTED');
    return response.json();
  };
  const tokens = await request(config.token, { method: 'POST', headers, body: params });
  if (typeof tokens?.access_token !== 'string' || !/^[A-Za-z0-9._~+/-]{1,8192}={0,2}$/.test(tokens.access_token)) throw new Error('OAUTH_TOKEN_INVALID');
  const identity = await request(config.user, { headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: 'application/json', 'User-Agent': 'TxWiki' } });
  if (!identity || typeof identity !== 'object' || Array.isArray(identity)) throw new Error('OAUTH_IDENTITY_INVALID');
  const rawSubject = custom ? Object.hasOwn(identity, config.subjectField) && identity[config.subjectField] : provider === 'google' ? identity.sub : identity.id;
  const rawIdentifier = typeof rawSubject === 'string' || Number.isSafeInteger(rawSubject) ? String(rawSubject) : '';
  if (!rawIdentifier || Buffer.byteLength(rawIdentifier, 'utf8') > 255 || /[\x00-\x20\x7f]/.test(rawIdentifier))
    throw new Error('OAUTH_IDENTITY_INVALID');
  if (!custom && !/^[a-zA-Z0-9_-]+$/.test(rawIdentifier)) throw new Error('OAUTH_IDENTITY_INVALID');
  const subject = custom ? crypto.createHash('sha256').update(rawIdentifier).digest('hex') : rawIdentifier;
  const account = custom ? Object.hasOwn(identity, config.displayField) && identity[config.displayField] : provider === 'google' ? identity.email : provider === 'discord' ? identity.username : identity.login;
  return { subject, displayName: String(account || identity.name || identity.global_name || rawIdentifier).slice(0, 255) };
}
module.exports = { providers, createSecretStore, validateConnection, providerIdentity, customProvider, oauthSetting, normalizeCustomProvider, customProviderSlug, providerBrand };
