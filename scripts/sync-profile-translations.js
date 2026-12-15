const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'custom/templates/default/src/lib/i18n-dict.ts'), 'utf8');
const pairs = new Map([
  ['Profile settings', 'Ajustes de perfil'], ['Connections', 'Conexiones'],
  ['Configure OAuth connections', 'Configurar conexiones OAuth'],
  ['Continue with', 'Continuar con'], ['My account', 'Mi cuenta'],
  ['Configured an OAuth connection', 'Configuró una conexión OAuth'],
  ['Deleted an OAuth connection', 'Eliminó una conexión OAuth'],
]);
const dictionary = source.split('export const EN: Record<string, string> = {')[1]?.split('\n};')[0] || '';
for (const pair of dictionary.matchAll(/("(?:\\.|[^"\\])*"):\s*("(?:\\.|[^"\\])*")/g)) {
  pairs.set(JSON.parse(pair[2]), JSON.parse(pair[1]));
}
for (const file of fs.readdirSync(path.join(root, 'languages'))) {
  if (!/^language_[A-Za-z0-9-]+\.json$/.test(file)) continue;
  const target = path.join(root, 'languages', file), values = JSON.parse(fs.readFileSync(target, 'utf8'));
  for (const [english, spanish] of pairs) {
    if (!Object.hasOwn(values, english)) values[english] = file === 'language_es.json' ? spanish : english;
  }
  fs.writeFileSync(target, JSON.stringify(values, null, 2) + '\n');
}
