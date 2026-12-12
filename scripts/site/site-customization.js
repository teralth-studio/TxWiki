'use strict';

const fonts = ['system', 'serif', 'monospace'];
const networks = ['Discord', 'GitHub', 'YouTube', 'Facebook', 'Instagram', 'X', 'LinkedIn', 'Mastodon', 'Bluesky', 'Reddit', 'Twitch', 'Telegram', 'TikTok', 'Threads', 'RSS'];
const modes = ['info', 'warning', 'success', 'error'];
const image = /^\/media\/[a-z0-9_-]{1,96}\.(?:png|jpg|gif|webp)$/i;
function invalid() { throw Object.assign(new Error('Review the site configuration fields.'), { status: 400 }); }
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value;
}
function text(value, limit) {
  if (typeof value !== 'string' || value.length > limit) invalid();
  return value.trim();
}
function link(value) {
  const raw = text(value, 2048);
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { invalid(); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) invalid();
  return url.href;
}
function appearance(value) {
  const v = object(value);
  if (![v.logoLight, v.logoDark].every(logo => typeof logo === 'string' && (!logo || image.test(logo))) ||
      !['light', 'dark'].includes(v.defaultTheme) || !fonts.includes(v.font) || !fonts.includes(v.codeFont) ||
      ![v.primary, v.secondary].every(color => typeof color === 'string' && (!color || /^#[a-f0-9]{6}$/i.test(color)))) invalid();
  return Object.fromEntries(['logoLight', 'logoDark', 'defaultTheme', 'font', 'codeFont', 'primary', 'secondary'].map(key => [key, v[key]]));
}
function layout(value) {
  const v = object(value), a = object(v.announcement);
  if (![v.pagination, v.reactions, a.enabled].every(flag => typeof flag === 'boolean') ||
      !modes.includes(a.style) || !Array.isArray(v.links) || v.links.length > 3 ||
      !Array.isArray(v.social) || v.social.length > networks.length) invalid();
  const message = text(a.message, 400), url = link(a.url), label = text(a.label, 80);
  if ((a.enabled && !message) || Boolean(url) !== Boolean(label)) invalid();
  const links = v.links.map(row => {
    const labels = Object.entries(object(row.titles));
    const href = link(row.url);
    if (!href || !labels.length || labels.length > 40 || labels.some(([key]) => !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(key))) invalid();
    const titles = Object.fromEntries(labels.map(([key, title]) => [key, text(title, 80)]).filter(([, title]) => title));
    if (!Object.keys(titles).length) invalid();
    return { url: href, titles };
  });
  const names = new Set();
  const social = v.social.map(row => {
    const href = link(row.url);
    if (!href || !networks.includes(row.network) || names.has(row.network)) invalid();
    names.add(row.network);
    return { network: row.network, url: href };
  });
  return { announcement: { enabled: a.enabled, style: a.style, message, url, label }, links, social, pagination: v.pagination, reactions: v.reactions };
}
function analytics(value) {
  const v = object(value), measurementId = text(v.measurementId, 32).toUpperCase();
  if (typeof v.enabled !== 'boolean' || (measurementId && !/^G-[A-Z0-9]{4,20}$/.test(measurementId)) || (v.enabled && !measurementId)) invalid();
  return { enabled: v.enabled, measurementId };
}
function robots(value) {
  const content = text(value, 24000);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) invalid();
  return content.replace(/\r\n?/g, '\n');
}

module.exports = { appearance, layout, analytics, robots };
