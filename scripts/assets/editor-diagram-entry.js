import mermaid from 'mermaid';
import DOMPurify from 'dompurify';
let queue = Promise.resolve();
export function sanitizeSVG(svg,title='',description=''){
  const clean=DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true,svgFilters:false},FORBID_TAGS:['foreignObject','script','a'],FORBID_ATTR:['href','xlink:href','onload','onclick'],RETURN_DOM:true});const element=clean.querySelector('svg');if(!element)throw Error('Could not render the diagram.');element.setAttribute('role','img');element.setAttribute('aria-label',title+(description?': '+description:''));return element.outerHTML;
}
export function render(source, { dark = false, id = 'wiki-diagram', title = '', description = '' } = {}) {
  const work = async () => {
    if (typeof source !== 'string' || source.length > 20000) throw new Error('Use a diagram of at most 20,000 characters.');
    if (/%%\s*\{|^\s*---|\bclick\s|!include/i.test(source)) throw new Error('Directives, click callbacks and external includes are disabled.');
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels:false, layout:'dagre',theme: dark ? 'dark' : 'default', maxTextSize: 20000, maxEdges: 200, suppressErrorRendering: true, flowchart: { htmlLabels: false,defaultRenderer:'dagre-wrapper' }, secure: ['securityLevel', 'htmlLabels','startOnLoad', 'layout','maxTextSize', 'maxEdges', 'themeCSS', 'dompurifyConfig'] });
    await mermaid.parse(source);
    const { svg } = await mermaid.render(id.replace(/[^a-z0-9_-]/gi, ''), source);
    return sanitizeSVG(svg,title,description);
  };
  const result = queue.then(work); queue = result.catch(() => {}); return result;
}
