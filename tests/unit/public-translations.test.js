const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),acorn=require('acorn'),esbuild=require('esbuild');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'custom/templates/default/js/src');
const locales=Object.fromEntries(['en','es','de','fr','pt-BR'].map(code=>[code,JSON.parse(fs.readFileSync(path.join(root,'languages',`language_${code}.json`),'utf8'))]));
function translateKeys(node,keys){
 if(!node)return;
 if(node.type==='Literal'&&typeof node.value==='string'&&node.value)keys.add(node.value);
 else if(node.type==='ConditionalExpression'){translateKeys(node.consequent,keys);translateKeys(node.alternate,keys);}
 else if(node.type==='LogicalExpression'){translateKeys(node.left,keys);translateKeys(node.right,keys);}
 else if(node.type==='MemberExpression'&&node.object.type==='ObjectExpression')for(const property of node.object.properties)translateKeys(property.value,keys);
}
function visit(node,keys){if(!node||typeof node!=='object')return;
 if(node.type==='CallExpression'&&node.callee.type==='Identifier'&&node.callee.name==='t')translateKeys(node.arguments[0],keys);
 for(const child of Object.values(node)){if(Array.isArray(child))child.forEach(value=>visit(value,keys));else if(child&&typeof child==='object')visit(child,keys);}
}
test('public runtime text, conditional labels and navigation have keys in every bundled locale',()=>{
 const keys=new Set(['Overview','Notifications','Connections','Security','Avatar','Registration date','Followers and following','Activity history','Nobody (only me)','All users','Only users I follow','Yes','Somewhat','No','Loading','Bold','Undo','Redo','Italic','Underline','Insert/edit link','Insert/edit image','Insert table','Administrator','User','Author','Editor','Moderator','Reader']);
 function walk(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,item.name);if(item.isDirectory())walk(file);else if(/(?:Production.*|production.*|client)\.tsx$/.test(item.name)){const js=esbuild.transformSync(fs.readFileSync(file,'utf8'),{loader:'tsx',jsx:'transform'}).code;visit(acorn.parse(js,{ecmaVersion:'latest',sourceType:'module'}),keys);}}}
 walk(source);assert.ok(keys.size>220);
 for(const [locale,values]of Object.entries(locales))for(const key of keys)assert.equal(typeof values[key],'string',`${locale} missing ${key}`);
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
test('role labels translate defaults, preserve custom names and render untrusted names as text',()=>{
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 const compiled=esbuild.transformSync(fs.readFileSync(path.join(source,'shared/production-components.tsx'),'utf8'),{loader:'tsx',format:'cjs'}).code;
 const module={exports:{}};
 const load=name=>name==='./client'?{useClient:()=>({t:key=>locales.es[key]||key})}:name==='./Button'?{Button:()=>null}:require(name);
 new Function('require','module','exports',compiled)(load,module,module.exports);
 const render=props=>renderToStaticMarkup(React.createElement(module.exports.RoleBadge,props));
 assert.equal(render({role:'user'}),'<span class="badge">Usuario</span>');
 assert.equal(render({role:'administrator',label:'Project team'}),'<span class="badge">Project team</span>');
 assert.equal(render({role:'constructor'}),'<span class="badge">constructor</span>');
 assert.ok(render({role:'custom',label:'<img src=x onerror=alert(1)>'}).includes('&lt;img'));
});
