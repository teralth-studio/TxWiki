'use strict';

const { createHash } = require('node:crypto');

const style = '<style>' +
  '#bootSkeleton{--boot-fill:#232323;--boot-surface:#090909;--boot-edge:#242424;display:grid;grid-template-columns:minmax(0,230px) minmax(0,1fr) minmax(0,200px);grid-template-rows:58px 1fr;position:fixed;inset:0;z-index:100000;isolation:isolate;background:var(--boot-surface);padding:0;margin:0;pointer-events:none}' +
  '.theme-light #bootSkeleton{--boot-fill:#e8e8e8;--boot-surface:#fff;--boot-edge:#eee}' +
  '#bootSkeleton~#app,#bootSkeleton~#installer-root{visibility:hidden}' +
  '#bootSkeleton .boot-head{grid-column:1/-1;padding:18px;border-bottom:1px solid var(--boot-edge)}' +
  '#bootSkeleton .boot-side,#bootSkeleton .boot-outline{padding:20px 16px}' +
  '#bootSkeleton .boot-side{border-inline-end:1px solid var(--boot-edge)}' +
  '#bootSkeleton .boot-body{padding:clamp(24px,5vw,70px)}' +
  '#bootSkeleton i{display:block;width:100%;height:13px;margin-bottom:13px;border-radius:8px;background:var(--boot-fill);animation:bootPulse 1.6s ease-in-out infinite alternate}' +
  '#bootSkeleton .boot-head i{width:150px;height:20px}' +
  '#bootSkeleton .boot-body i:first-child{width:62%;height:36px;margin-bottom:28px}' +
  '#bootSkeleton i:last-child{width:70%}' +
  '#bootSkeleton[data-boot-surface=admin]{grid-template-columns:minmax(0,230px) minmax(0,1fr)}' +
  '#bootSkeleton[data-boot-surface=admin] .boot-outline{display:none}' +
  '#bootSkeleton[data-boot-surface=auth]{place-items:center;display:grid;grid-template:1fr/1fr;padding:16px}' +
  '#bootSkeleton[data-boot-surface=auth] .boot-card{width:min(100%,430px);border:1px solid var(--boot-edge);border-radius:18px;padding:28px;background:var(--boot-surface)}' +
  '#bootSkeleton[data-boot-surface=auth] i{height:36px;margin:14px 0;width:100%}' +
  '#bootSkeleton[data-boot-surface=auth] i:first-child{width:45%;height:22px}' +
  '#bootSkeleton[data-boot-surface=auth] i:nth-child(2){width:70%;height:13px;margin-bottom:28px}' +
  '@media(max-width:940px){#bootSkeleton,#bootSkeleton[data-boot-surface=admin]{grid-template-columns:minmax(0,1fr)}#bootSkeleton .boot-side,#bootSkeleton .boot-outline{display:none}}' +
  '@media(prefers-reduced-motion:reduce){#bootSkeleton i{animation:none}}@keyframes bootPulse{to{opacity:.56}}' +
  '</style>';

function withBootSkeleton(html, surface, installer = false) {
  if (!['admin', 'auth', 'installer', 'wiki'].includes(surface))
    throw new Error('Invalid boot skeleton surface');
  const mount = installer ? 'installer-root' : 'app';
  const blocks = '<i></i><i></i><i></i>';
  const layout = surface === 'auth'
    ? '<div class="boot-card" aria-hidden="true">' + blocks + '<i></i><i></i></div>'
    : '<div class="boot-head" aria-hidden="true"><i></i></div><div class="boot-side" aria-hidden="true">' +
      blocks + '</div><div class="boot-body" aria-hidden="true">' + blocks +
      '</div><div class="boot-outline" aria-hidden="true">' + blocks + '</div>';
  const skeleton = '<div id="bootSkeleton" data-boot-surface="' + surface +
    '" role="status" aria-label="Loading">' + layout + '</div>';
  const prepared = html.replace('</head>', style + '</head>');
  const lowerHtml = prepared.toLowerCase();
  const mainMount = '<main id="app">';
  const mainStart = lowerHtml.indexOf(mainMount);
  if (mainStart !== -1)
    return prepared.slice(0, mainStart) + skeleton + prepared.slice(mainStart);
  const doubleQuotedMount = '<div id="' + mount + '"';
  const singleQuotedMount = "<div id='" + mount + "'";
  const doubleStart = lowerHtml.indexOf(doubleQuotedMount);
  const singleStart = lowerHtml.indexOf(singleQuotedMount);
  const mountStart = doubleStart === -1
    ? singleStart
    : singleStart === -1 ? doubleStart : Math.min(doubleStart, singleStart);
  if (mountStart === -1) return prepared;
  const openingEnd = prepared.indexOf('>', mountStart);
  if (openingEnd === -1) return prepared;
  const closingStart = lowerHtml.indexOf('</div>', openingEnd + 1);
  if (closingStart === -1) return prepared;
  const mountEnd = closingStart + '</div>'.length;
  return prepared.slice(0, mountStart) + skeleton + '<div id="' + mount + '"></div>' +
    prepared.slice(mountEnd);
}

const bootStyleHash = "'sha256-" + createHash('sha256').update(style.slice(7, -8)).digest('base64') + "'";

module.exports = { withBootSkeleton, bootStyleHash };