const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../e2e/editor-gallery-visual.spec.ts'),'utf8');
const reference=source.match(/const blocks=`([\s\S]*?)`;/)[1].replace('<h1>Block reference</h1>','<h2>Block reference</h2>');
const {cleanContent}=require('../../scripts/editor-content');
const formats=`<h1>Public content reference</h1>
<p>Original content: <strong>Bold example</strong>, <em>Italic example</em>, <u>Underline example</u>, <s>Strikethrough example</s>, H<sub>2</sub>O and x<sup>2</sup>.</p>
<h2>Formatting</h2><h3>Third level</h3><h4>Fourth level</h4><h5>Fifth level</h5><h6>Sixth level</h6>
<p style="text-align:center;line-height:2"><span style="color:#dc2626;background-color:#fef08a;font-size:24px;font-family:Georgia">Formatted text</span></p>
<h2 style="text-align:right">Aligned heading</h2><p style="padding-left:40px">Indented paragraph</p>
<p style="padding-left:320px">Deeply indented paragraph</p>
<ul><li>Bullet item<ul><li>Nested bullet</li></ul></li></ul><ol><li>Numbered item</li><li>Second item</li></ol>
<ol start="3" style="list-style-type:upper-roman"><li>Styled ordered item</li></ol>
<blockquote><p>Quotation content</p></blockquote><p><a href="https://example.test">Text link</a></p>
<p><span data-badge="neutral">Neutral badge</span> <span data-badge="info">Information badge</span> <span data-badge="warning">Warning badge</span> <span data-badge="error">Error badge</span></p>
<table><caption>Table caption</caption><thead><tr><th>Component</th><th>Status</th></tr></thead><tbody><tr><td style="text-align:right;vertical-align:middle;border-style:dashed;border-width:2px;padding:12px">Table data</td><td>Available</td></tr></tbody></table>
<pre><code class="language-javascript">const active = true;</code></pre>
<pre>Bare code sample</pre>
<div class="hint wiki-callout success" data-callout="success"><div class="wiki-callout-heading"><i class="hint-icon fa-solid fa-circle-check" aria-hidden="true"></i><strong class="wiki-callout-title">Success message</strong></div><div class="hint-body"><p>Callout content</p></div></div>
<div class="hint wiki-callout warning" data-callout="warning"><strong>Warning message</strong><p>Warning content</p></div>
<div class="hint wiki-callout error" data-callout="error"><strong>Error message</strong><p>Error content</p></div>
<div class="hint wiki-callout custom" data-callout="custom" data-color="#8b5cf6"><strong>Custom message</strong><p>Custom content</p></div>
<div class="wiki-card-grid" data-columns="3"><a class="external-link-card" href="https://example.test/a"><span><strong>First card</strong><small>First description</small></span></a><a class="external-link-card" href="https://example.test/b"><span><strong>Second card</strong><small>Second description</small></span></a><a class="external-link-card" href="https://example.test/c"><span><strong>Third card</strong><small>Third description</small></span></a></div>
<div class="wiki-card-grid"><a class="external-link-card" href="https://example.test/default-a"><strong>Default first card</strong></a><a class="external-link-card" href="https://example.test/default-b"><strong>Default second card</strong></a></div>
<div class="wiki-code-group"><section class="wiki-code-file" data-filename="main.js" data-language="javascript" data-line-numbers="true" data-highlight="2" data-collapsed="false"><pre>const first = 1;\nconst second = 2;</pre></section><section class="wiki-code-file" data-filename="config.yml" data-language="yaml"><pre>enabled: true</pre></section></div>
<div class="wiki-code-group"><section class="wiki-code-file" data-filename="long.txt" data-language="text" data-collapsed="true"><pre>${Array.from({length:32},(_,i)=>'Line '+(i+1)).join('\n')}</pre></section></div>
<ul data-reader-tasks="true"><li><input type="checkbox" disabled>Reader task</li></ul>
<p>Inline <span data-spoiler="true">Private answer</span></p>
<p>Mention: <span class="wiki-mention">@documentation-author</span></p><p class="wiki-attachment"><a href="/attachments/0123456789abcdef0123456789abcdef">guide.pdf (1 KB)</a></p>
<p data-internal="true">INTERNAL CONTENT MUST NEVER REACH THE READER</p>
<figure class="wiki-gallery" data-gallery="grid"><figure><img src="/test-image.svg" alt="Grid first"><figcaption>First image</figcaption></figure><figure><img src="/test-image.svg" alt="Grid second"><figcaption>Second image</figcaption></figure></figure>
<pre data-diagram="plantuml" data-title="PlantUML fixture">@startuml\nAlice -> Bob: Hello\n@enduml</pre>`;
// Match the public API boundary: source is cleaned before the browser receives it.
module.exports={source:formats+reference,html:cleanContent(formats+reference)};
