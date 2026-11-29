'use strict';
const https = require('node:https'),
  sanitize = require('sanitize-html');
const { targetUrl, resolvePublic } = require('./editor-link-checker');
function validatePlantUml(source) {
  if (
    typeof source !== 'string' ||
    source.length > 20000 ||
    /(?:^|\n)\s*!|%\s*[a-z_]+\s*\(|(?:https?|file|ftp):|<\s*img|\[\[/i.test(source)
  )
    throw Object.assign(Error('External includes, URLs and preprocessor functions are disabled.'), {
      status: 400,
    });
  return source;
}
function sanitizeSvg(value) {
  const attrs = (attributes) =>
    Object.fromEntries(
      Object.entries(attributes).filter(([key, text]) => {
        if (['fill', 'stroke'].includes(key))
          return /^(?:#[a-f0-9]{3,8}|none|currentColor|transparent|black|white|red|blue|green|gray|grey)$/i.test(
            text,
          );
        if (key === 'font-family') return /^[a-z0-9 ,_-]{1,100}$/i.test(text);
        if (['text-anchor', 'dominant-baseline'].includes(key)) return /^[a-z-]{1,20}$/i.test(text);
        if (key === 'transform')
          return (
            text.length <= 500 &&
            /^(?:(?:translate|scale|rotate|matrix|skewX|skewY)\([\d., eE+-]+\)\s*)+$/.test(text)
          );
        return (
          [
            'x',
            'y',
            'x1',
            'y1',
            'x2',
            'y2',
            'width',
            'height',
            'cx',
            'cy',
            'r',
            'rx',
            'ry',
            'points',
            'd',
            'stroke-width',
            'font-size',
            'viewBox',
            'viewbox',
          ].includes(key) &&
          text.length <= 100000 &&
          /^[a-z0-9., eE%+-]+$/i.test(text)
        );
      }),
    );
  return sanitize(String(value), {
    allowedTags: [
      'svg',
      'g',
      'path',
      'rect',
      'circle',
      'ellipse',
      'line',
      'polyline',
      'polygon',
      'text',
      'tspan',
      'defs',
      'marker',
      'title',
      'desc',
    ],
    allowedAttributes: {
      '*': [
        'x',
        'y',
        'x1',
        'y1',
        'x2',
        'y2',
        'width',
        'height',
        'cx',
        'cy',
        'r',
        'rx',
        'ry',
        'points',
        'd',
        'fill',
        'stroke',
        'stroke-width',
        'transform',
        'font-size',
        'font-family',
        'text-anchor',
        'dominant-baseline',
        'viewBox',
        'viewbox',
        'xmlns',
        'role',
      ],
    },
    parser: { lowerCaseAttributeNames: false, lowerCaseTags: false },
    allowedSchemes: [],
    disallowedTagsMode: 'completelyDiscard',
    nonTextTags: ['script', 'style', 'foreignObject', 'a'],
    transformTags: {
      '*': (tagName, attributes) => ({ tagName, attribs: attrs(attributes) }),
      svg: (tagName, attributes) => ({
        tagName,
        attribs: { ...attrs(attributes), xmlns: 'http://www.w3.org/2000/svg', role: 'img' },
      }),
    },
  });
}
async function renderPlantUml(source, config) {
  if (!config.plantumlEnabled || !config.plantumlServer)
    throw Object.assign(Error('PlantUML is not enabled.'), { status: 404 });
  validatePlantUml(source);
  const url = targetUrl(config.plantumlServer.replace(/\/$/, '') + '/svg');
  if (url.protocol !== 'https:')
    throw Object.assign(Error('The configured PlantUML server must use HTTPS.'), { status: 503 });
  const address = await resolvePublic(url);
  const svg = await new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'POST',
        agent: false,
        timeout: 5000,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(source) },
        lookup: (_hostname, opts, callback) =>
          opts?.all ? callback(null, [address]) : callback(null, address.address, address.family),
      },
      (response) => {
        if (response.statusCode !== 200) {
          response.destroy();
          reject(Error('The diagram server could not render this diagram.'));
          return;
        }
        let length = 0;
        const chunks = [];
        response.on('data', (chunk) => {
          length += chunk.length;
          if (length > 1024 * 1024) response.destroy(Error('Diagram output is too large.'));
          else chunks.push(chunk);
        });
        response.on('error', reject);
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      },
    );
    req.on('timeout', () => req.destroy(Error('Diagram rendering timed out.')));
    req.on('error', reject);
    req.end(source);
  });
  const clean = sanitizeSvg(svg);
  if (!clean.includes('<svg')) throw Error('Invalid diagram output.');
  return clean;
}
module.exports = { validatePlantUml, sanitizeSvg, renderPlantUml };
