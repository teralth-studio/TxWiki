'use strict';

const { parseDocument } = require('yaml');
const { valid } = require('./editor-contract/block-schema');

const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
const reservedKeys = new Set(['__proto__', 'constructor', 'prototype']);
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = (value, limit = 1000) => typeof value === 'string' ? value.slice(0, limit) : '';
const json = value => value === undefined ? '' : JSON.stringify(value, null, 2).slice(0, 20000);
const invalid = message => Object.assign(new Error(message), { status: 400 });

function parseOpenApi(source) {
  if (typeof source !== 'string' || !source.trim() || Buffer.byteLength(source) > 1024 * 1024) {
    throw invalid('Use a JSON or YAML file no larger than 1 MB.');
  }
  let spec;
  try {
    const document = parseDocument(source, { uniqueKeys: true, schema: 'core', strict: true });
    if (document.errors.length) throw invalid('Invalid JSON or YAML.');
    spec = document.toJS({ maxAliasCount: 0 });
  } catch {
    throw invalid('Invalid JSON or YAML. Aliases are unsupported.');
  }
  let nodes = 0;
  function inspect(value, depth) {
    if (++nodes > 50000 || depth > 50) throw invalid('The specification is too complex.');
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (reservedKeys.has(key)) throw invalid('Unsafe object key.');
      if (key === '$ref' && (typeof item !== 'string' || !item.startsWith('#/'))) {
        throw invalid('Remote references are unsupported.');
      }
      inspect(item, depth + 1);
    }
  }
  inspect(spec, 0);
  if (!/^3\.\d(?:\.\d+)?$/.test(text(spec?.openapi, 20)) && spec?.swagger !== '2.0') {
    throw invalid('Use OpenAPI 3.x or Swagger 2.0.');
  }
  const endpoints = [];
  for (const [path, rawOperations] of Object.entries(record(spec.paths))) {
    if (!valid('data-path', path)) continue;
    const operations = record(rawOperations);
    for (const [method, rawOperation] of Object.entries(operations)) {
      if (!methods.has(method) || !rawOperation || typeof rawOperation !== 'object' || Array.isArray(rawOperation)) continue;
      const operation = rawOperation;
      if (endpoints.length >= 80) throw invalid('Import at most 80 endpoints at a time.');
      const inherited = Array.isArray(operations.parameters) ? operations.parameters : [];
      const local = Array.isArray(operation.parameters) ? operation.parameters : [];
      const parameters = new Map();
      for (const item of [...inherited.slice(0, 40), ...local.slice(0, 40)]) {
        const parameter = record(item);
        const name = text(parameter.name, 150);
        const location = text(parameter.in, 20);
        if (name && location) parameters.set(location + '/' + name, { name, location, description: text(parameter.description) });
      }
      const request = record(operation.requestBody?.content?.['application/json']);
      const responses = Object.entries(record(operation.responses))
        .filter(([status]) => /^[1-5]\d{2}$/.test(status))
        .slice(0, 20)
        .map(([status, response]) => ({
          status, description: text(response?.description),
          example: json(response?.content?.['application/json']?.example ?? response?.examples?.['application/json']),
        }));
      endpoints.push({
        path, method: method.toUpperCase(), title: text(operation.summary, 150), description: text(operation.description, 5000),
        parameters: [...parameters.values()], schema: json(request.schema), example: json(request.example), responses,
      });
    }
  }
  if (!endpoints.length) throw invalid('No supported endpoints were found.');
  return endpoints;
}

module.exports = { parseOpenApi };
