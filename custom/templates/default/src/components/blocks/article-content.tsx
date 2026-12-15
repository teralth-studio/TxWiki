import DOMPurify from "dompurify";
import { BLOCK_SPECS, type EditorBlock } from "@/data/admin/blocks";
import { acceptsChild, maxNestedDepth, maxSlotBlocks, validSlot } from "@/data/admin/nested-blocks";
import { Callout } from "./basic";
import { MathBlock, MathInline, Diagram } from "./data";
import { CodeBlock } from "./code";
import type { ReactNode } from "react";
import { EditorBlockView } from "@/components/blocks/editor-blocks";

const specs = new Map(BLOCK_SPECS.filter(({family})=>!["Formato y herramientas","Importación y exportación"].includes(family)).map(spec=>[spec.name,spec]));
const attribute = "data-tx-block";
const identifier = "data-tx-id";
const slotAttribute = "data-tx-slot";
const validIdentifier = /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|legacy-\d{1,10})$/;
const attrEscapes: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "&": "\\u0026" };
const editorialSanitizeOptions = {USE_PROFILES:{html:true},ADD_TAGS:["iframe"],
  ADD_ATTR:["allow","allowfullscreen","sandbox","referrerpolicy","loading",attribute,identifier,slotAttribute],
  FORBID_TAGS:["form","textarea","button","style"],FORBID_ATTR:["srcdoc","formaction"]};
DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
  if (data.attrName === attribute)
    data.attrValue = data.attrValue.replace(/[<>&]/g, character => attrEscapes[character] ?? character);
});

function cleanBlockAttributes(html: string) {
  if (!html.includes(attribute)) return html;
  const source = document.createElement("template");
  source.innerHTML = html;
  for (const element of source.content.querySelectorAll("div[data-tx-block]")) {
    const raw = element.getAttribute(attribute);
    if (raw) element.setAttribute(attribute, raw.replace(/[<>&]/g, character => attrEscapes[character] ?? character));
  }
  return source.innerHTML;
}

function readBlock(element: Element, id: string): EditorBlock | null {
  const encoded = element.getAttribute(attribute);
  if (!encoded || encoded.length > 65000 || element.tagName !== "DIV") return null;
  try {
    const data: unknown = JSON.parse(encoded);
    if (!Array.isArray(data) || data.length !== 2 || typeof data[0] !== "string" ||
        !data[1] || Array.isArray(data[1]) || typeof data[1] !== "object") return null;
    const spec = specs.get(data[0]);
    if (!spec) return null;
    const values = Object.fromEntries(Object.entries(data[1]).flatMap(([key,value])=>{
      if (typeof value !== "string" || value.length > 30000) return [];
      if (key==="Vista local") return safeImage(value)?[[key,value]]:[];
      if (key==="Adjunto URL" && /^\/attachments\/[a-f0-9]{32}$/.test(value)) return [[key,value]];
      if (key==="Tamaño del archivo" && /^\d{1,8}$/.test(value)) return [[key,value]];
      if (!spec.fields.includes(key)) return [];
      if (key==="URL"&&spec.name==="Galería") return [[key,value]];
      if (key==="Destino" || key==="URL" || key==="URL posterior") return safeLink(value) ? [[key,value]] : [];
      return [[key,value]];
    }));
    return {id,name:spec.name,values};
  } catch { return null; }
}

export function safeLink(value:string) {
  if (!value || /[\u0000-\u0020\\]/.test(value) || value.startsWith("//")) return false;
  if (value.startsWith("/") || value.startsWith("#")) return true;
  try { const url=new URL(value); return ["https:","http:","mailto:"].includes(url.protocol)&&!url.username&&!url.password; }
  catch { return false; }
}

function safeImage(value:string) {
  return value.startsWith("/media/") && safeLink(value);
}

export function splitEditorial(html: string) {
  const sanitized = DOMPurify.sanitize(html, editorialSanitizeOptions);
  const safe = cleanBlockAttributes(sanitized);
  const fragment = document.createElement("template");
  fragment.innerHTML=safe;
  for(const frame of fragment.content.querySelectorAll("iframe")){
    const url=frame.getAttribute("src")||"";
    if(!/^https:\/\/(?:www\.youtube-nocookie\.com|www\.youtube\.com|player\.vimeo\.com|www\.google\.com|maps\.google\.com|discord\.com)\//.test(url)){frame.remove();continue;}
    frame.setAttribute("sandbox","allow-scripts allow-same-origin allow-presentation");
    frame.setAttribute("referrerpolicy","no-referrer");
    frame.setAttribute("loading","lazy");
  }
  for(const input of fragment.content.querySelectorAll("input")){
    if(input.type!=="checkbox"){input.remove();continue;}
    input.disabled=true;
  }
  const chunks:{html?:string;block?:EditorBlock}[]=[];
  const identifiers=new Set(Array.from(fragment.content.querySelectorAll(`div[${attribute}][${identifier}]`),
    element => element.getAttribute(identifier) ?? "").filter(id => validIdentifier.test(id)));
  const usedIds=new Set<string>();
  let nextLegacy=0;
  function identify(block: EditorBlock) {
    if (!validIdentifier.test(block.id) || usedIds.has(block.id)) {
      while (identifiers.has(`legacy-${nextLegacy}`)) nextLegacy++;
      block.id=`legacy-${nextLegacy++}`;
    }
    usedIds.add(block.id);
  }
  function readSlots(element: Element, block: EditorBlock, depth: number) {
    identify(block);
    if (depth >= maxNestedDepth) return;
    for (const section of element.children) {
      const slot=section.getAttribute(slotAttribute);
      if (section.tagName !== "DIV" || slot === null || !validSlot(block.name, slot)) continue;
      for (const child of section.children) {
        const extracted=readBlock(child, child.getAttribute(identifier) || "");
        if (!extracted || !acceptsChild(block.name, slot, extracted.name)) continue;
        const items=((block.slots ??= {})[slot] ??= []);
        if (items.length >= maxSlotBlocks) break;
        readSlots(child, extracted, depth + 1);
        items.push(extracted);
      }
    }
  }
  let prose = "";
  for (const node of [...fragment.content.childNodes]) {
    const block=node instanceof Element?readBlock(node,node.getAttribute(identifier)||""):null;
    if (block) {
      readSlots(node as Element, block, 0);
      if(prose)chunks.push({html:prose});
      prose="";
      chunks.push({block});
    } else if (node instanceof Element) prose+=node.outerHTML;
    else if(node.nodeType===Node.TEXT_NODE) {
      const text=document.createElement("span");
      text.textContent=node.textContent;
      prose+=text.innerHTML;
    }
  }
  if(prose)chunks.push({html:prose});
  return chunks;
}

export function encodeEditorBlock(block:EditorBlock, fallback:string, renderChild?: (block: EditorBlock) => string) {
  const container=document.createElement("div");
  container.setAttribute(attribute, JSON.stringify([block.name,block.values]).replace(/[<>&]/g, character => attrEscapes[character] ?? character));
  if(validIdentifier.test(block.id))container.setAttribute(identifier,block.id);
  if(block.name.startsWith("Nota interna"))container.setAttribute("data-internal","true");
  container.innerHTML=fallback;
  const attachment=block.values["Adjunto URL"];
  if(attachment&&/^\/attachments\/[a-f0-9]{32}$/.test(attachment)&&!container.querySelector("a")){
    const anchor=document.createElement("a");
    anchor.href=attachment;
    anchor.textContent=block.values["Archivo"]||"";
    container.append(anchor);
  }
  for (const [slot, children] of Object.entries(block.slots ?? {})) {
    if (!validSlot(block.name,slot)) continue;
    const region=document.createElement("div");
    region.setAttribute(slotAttribute,slot);
    region.innerHTML=children.filter(child=>acceptsChild(block.name,slot,child.name))
      .map(child=>renderChild?.(child) ?? encodeEditorBlock(child,"")).join("");
    if (region.hasChildNodes()) container.append(region);
  }
  return container.outerHTML;
}

function previousBlocks(html:string):ReactNode[] {
  const template=document.createElement("template");
  template.innerHTML=html;
  return Array.from(template.content.childNodes,(node,index)=>{
    if(!(node instanceof Element))return node.textContent;
    const content=node.textContent||"";
    const id=node.id||undefined;
    const diagram=node.getAttribute("data-diagram");
    if(diagram==="mermaid"||diagram==="plantuml")return <div key={index} id={id}><Diagram source={content} engine={diagram==="mermaid"?"Mermaid":"PlantUML"}/></div>;
    const math=node.getAttribute("data-math");
    if(math==="inline")return <span key={index} id={id}><MathInline tex={content}/></span>;
    if(math==="block")return <div key={index} id={id}><MathBlock tex={content}/></div>;
    const kind=node.getAttribute("data-callout");
    if(kind&&["info","success","warning","error","custom"].includes(kind)){
      const title=node.querySelector(".wiki-callout-title,strong");
      const body=node.querySelector(".hint-body")||node.cloneNode(true) as Element;
      if(body!==node.querySelector(".hint-body"))body.querySelector(".wiki-callout-heading,strong")?.remove();
      const tone=kind==="success"||kind==="warning"||kind==="error"?kind:"info";
      return <div key={index} id={id}><Callout kind={tone} title={title?.textContent||""}><div dangerouslySetInnerHTML={{__html:body.innerHTML}}/></Callout></div>;
    }
    if(node.matches(".wiki-code-file,.wiki-code-group,pre")){
      const files=(node.matches(".wiki-code-group")?[...node.querySelectorAll(".wiki-code-file")]:[node]).map(file=>({
        code:file.querySelector("pre")?.textContent||file.textContent||"",
        name:file.getAttribute("data-filename")||"code",
        lang:file.getAttribute("data-language")||file.querySelector("code")?.className.split("language-")[1]||"text",
        lineNumbers:file.getAttribute("data-line-numbers")==="true",
      }));
      if(files.length)return <div key={index} id={id}><CodeBlock files={files}/></div>;
    }
    return <div key={index} dangerouslySetInnerHTML={{__html:node.outerHTML}}/>;
  });
}

export function PublishedBlock({block,internal=false}:{block:EditorBlock;internal?:boolean}) {
  if (!internal && block.name.startsWith("Nota interna")) return null;
  return <EditorBlockView blockId={block.id} name={block.name} values={block.values} slots={block.slots}
    renderSlot={slot => {
      const children=block.slots?.[slot];
      return children?.length ? <div className="tx-nested-blocks">
        {children.map(child=><PublishedBlock key={child.id} block={child} internal={internal}/>)}
      </div> : null;
    }}/>;
}

export function ArticleContent({html,internal=false}:{html:string;internal?:boolean}) {
  return <>{splitEditorial(html).map(({html:chunk,block},index)=>block?
    <PublishedBlock key={index} block={block} internal={internal}/>:
    <div key={index}>{previousBlocks(chunk||"")}</div>)}</>;
}
