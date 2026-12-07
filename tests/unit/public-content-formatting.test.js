const {test}=require('node:test'),assert=require('node:assert/strict');
const {cleanContent}=require('../../scripts/editor-content');
test('public content preserves bounded TinyMCE heading alignment and paragraph indentation',()=>{
 for(const tag of ['p','h1','h2','h3','h4','h5','h6']){
  const html=cleanContent(`<${tag} style="text-align:right;line-height:1.8;padding-left:40px">Saved content</${tag}>`);
  for(const property of ['text-align:right','line-height:1.8','padding-left:40px'])assert.ok(html.includes(property),`${tag}: ${property}`);
 }
});
test('new text formatting rejects layout overlays, URLs, oversized indentation and private notes',()=>{
 const html=cleanContent('<h2 style="position:fixed;inset:0;z-index:9999;background:url(https://evil.test);padding-left:999999px;line-height:99;text-align:expression(alert(1))">Public title</h2><p data-internal="true" style="padding-left:40px">PRIVATE</p>');
 assert.match(html,/Public title/);assert.doesNotMatch(html,/style=|PRIVATE|evil|expression|position|inset|z-index/);
});
test('table cell formatting and list styles survive while hostile styles remain rejected',()=>{
 const input='<ol start="3" style="list-style-type:upper-roman"><li>Numbered</li></ol><table><tr><td style="text-align:right;vertical-align:middle;border-style:dashed;border-width:2px;padding:12px;background-color:#ffeeaa;position:fixed;background-image:url(https://evil.test)">Cell</td></tr></table>';
 const html=cleanContent(input);
 for(const value of ['start="3"','list-style-type:upper-roman','text-align:right','vertical-align:middle','border-style:dashed','padding:12px','background-color:#ffeeaa'])assert.ok(html.includes(value),value);
 assert.doesNotMatch(html,/fixed|url\(|evil|background-image/);
 assert.doesNotMatch(cleanContent('<ol start="999999999" style="list-style-type:expression(alert(1))"><li>List</li></ol>'),/start=|style=/);
 assert.match(cleanContent('<table><tr><td style="border:2px dashed #112233">Cell</td></tr></table>'),/border:2px dashed #112233/);
 assert.doesNotMatch(cleanContent('<table style="border:999px solid #112233"><tr><td style="border:2px solid url(https://evil.test)">Cell</td></tr></table>'),/style=|url\(|evil/);
});
