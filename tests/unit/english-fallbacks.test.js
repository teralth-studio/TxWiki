const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');

const root = path.join(__dirname, '..', '..');
const source = path.join(root, 'custom/templates/default/src');

function loadModule(file, dependencies = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: name => {
      if (!Object.hasOwn(dependencies, name)) throw new Error('Unexpected dependency: ' + name);
      return dependencies[name];
    },
  }, { filename: file });
  return module.exports;
}

test('React translations fall back to English, then the Spanish source string', () => {
  const dictionary = loadModule(path.join(source, 'lib/i18n-dict.ts'));
  const { translate } = loadModule(path.join(source, 'lib/i18n.ts'), { './i18n-dict': dictionary });
  assert.equal(translate('fr', 'Llaves de acceso'), 'Passkeys');
  assert.equal(translate('de', 'Cerrar sesión'), 'Abmelden');
  assert.equal(translate('en', 'Texto sin traducir'), 'Texto sin traducir');
  assert.equal(translate('en', 'Sitio cargado en {n}s', { n: '0.18' }), 'Site loaded in 0.18s');
});

test('public HTML shell contains no Spanish UI copy that bypasses React translations', () => {
  const html = fs.readFileSync(require('../../scripts/project-layout').publicFile('index.html'), 'utf8');
  for (const phrase of [
    'Cerrar menú',
    'Documentación',
    'Buscar documentación',
    'Iniciar sesión',
    'Cambiar contraseña',
    'Cerrar sesión',
    '¿Te resultó útil esta página?',
  ]) assert.ok(!html.includes(phrase), `Public HTML still has the Spanish fallback: ${phrase}`);
  assert.match(html, /Loading/);
});
