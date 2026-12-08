const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const root = path.resolve(__dirname, '../..'), source = path.join(root, 'custom/templates/default/src');
const locales = Object.fromEntries(['en','es','de','fr','pt-BR'].map(code => [code, JSON.parse(fs.readFileSync(path.join(root,'languages',`language_${code}.json`),'utf8'))]));
function parse(file) {
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.ESNext, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}
test('every literal translation on the public React surfaces has an English fallback', () => {
  const dictionary = parse(path.join(source, 'lib/i18n-dict.ts'));
  const english = dictionary.statements.flatMap(node => node.declarationList?.declarations ?? []).find(node => node.name.text === 'EN');
  const fallback = new Set(english.initializer.properties.map(node => node.name.text));
  const keys = new Set();
  function argument(node) {
    if (node && ts.isStringLiteral(node)) keys.add(node.text);
    if (node && ts.isConditionalExpression(node)) { argument(node.whenTrue); argument(node.whenFalse); }
  }
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText() === 't') argument(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.tsx?$/.test(file) && !file.endsWith('.gen.ts')) visit(parse(file));
    }
  }
  walk(source);
  assert.ok(keys.size > 300);
  assert.deepEqual([...keys].filter(key => !fallback.has(key)), []);
});
test('locale catalogs preserve source interpolation and short search labels',()=>{
 const placeholders=value=>(value.match(/\{[a-zA-Z0-9_]+\}|%[sd]/g)||[]).sort();
 for(const [locale,values]of Object.entries(locales))for(const [key,english]of Object.entries(locales.en)){
  if(typeof english!=='string'){assert.equal(typeof values[key],typeof english,`${locale}: ${key}`);continue;}
  assert.equal(typeof values[key],'string',`${locale}: ${key}`);
  assert.deepEqual(placeholders(values[key]),placeholders(english),`${locale}: ${key}`);
 }
 for(const [code,label]of Object.entries({en:'Search…',es:'Buscar…',de:'Suchen…',fr:'Rechercher…','pt-BR':'Buscar…'}))assert.equal(locales[code]['Search…'],label);
});
test('public role badges render the name as React text', () => {
  const file = path.join(source, 'components/common/ui.tsx');
  const declaration = parse(file).statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'RoleBadge');
  const text = declaration.getText();
  assert.match(text, /\{t\(role\)\}/);
  assert.doesNotMatch(text, /dangerouslySetInnerHTML|innerHTML/);
});
