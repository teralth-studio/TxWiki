import DOMPurify from "dompurify";
import { BLOCK_SPECS, type EditorBlock } from "@/data/admin/blocks";
import { acceptsChild, maxNestedDepth, maxSlotBlocks, validSlot } from "@/data/admin/nested-blocks";
import { Badge, Callout, Columns, Countdown, Faq, InlineSpoiler, ReaderTasks, Steps, SyncedTabs, Term, useVars, Var, VarInput } from "./basic";
import { MathBlock, MathInline, Diagram } from "./data";
import { CodeBlock, InlineCommand, type CodeFile } from "./code";
import { Gallery, type GalleryItem } from "./media";
import { CopyButton } from "../common/ui";
import type { ReactNode } from "react";
import { EditorBlockView, PageEmbed, SearchField } from "@/components/blocks/editor-blocks";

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

export function splitEditorial(html: string, includeInternal = true) {
  const sanitized = DOMPurify.sanitize(html, editorialSanitizeOptions);
  const safe = cleanBlockAttributes(sanitized);
  const fragment = document.createElement("template");
  fragment.innerHTML=safe;
  if (!includeInternal) fragment.content.querySelectorAll("[data-internal]").forEach(note => note.remove());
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

function drawingFromMarkup(node: Element) {
  const raw = node.getAttribute("data-drawing");
  if (!raw || raw.length > 18000) return null;
  let drawing: { width?: unknown; height?: unknown; shapes?: unknown };
  try { drawing = JSON.parse(raw); }
  catch { return null; }
  if (!drawing || !Array.isArray(drawing.shapes)) return null;
  const dimension = (value: unknown, fallback: number) => typeof value === "number" && value > 0 && value <= 4096 ? value : fallback;
  const coordinate = (value: unknown): value is number => typeof value === "number" && Math.abs(value) <= 4096;
  const caption = node.querySelector("figcaption")?.textContent;
  return <figure className="wiki-drawing">
    <svg role="img" aria-label={caption ?? undefined} className="w-full rounded-md border bg-card text-foreground" viewBox={`0 0 ${dimension(drawing.width, 640)} ${dimension(drawing.height, 220)}`}>
      {drawing.shapes.slice(0, 200).map((shape, index) => {
        if (!shape || typeof shape !== "object") return null;
        const { type, x, y, toX, toY } = shape;
        if (!coordinate(x) || !coordinate(y) || !coordinate(toX) || !coordinate(toY)) return null;
        const angle = Math.atan2(toY - y, toX - x);
        const angleOffset = Math.PI / 6;
        const arrow = ` M${toX - 8 * Math.cos(angle - angleOffset)},${toY - 8 * Math.sin(angle - angleOffset)} L${toX},${toY} L${toX - 8 * Math.cos(angle + angleOffset)},${toY - 8 * Math.sin(angle + angleOffset)}`;
        if (type === "rect") return <rect key={index} x={Math.min(x,toX)} y={Math.min(y,toY)} width={Math.abs(toX-x)} height={Math.abs(toY-y)} fill="none" stroke="currentColor"/>;
        if (type === "line" || type === "arrow") return <path key={index} d={`M${x},${y} L${toX},${toY}${type === "arrow" ? arrow : ""}`} fill="none" stroke="currentColor" strokeWidth="2"/>;
        return null;
      })}
    </svg>
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

function LegacyCommand({ command, defaults }: { command: string; defaults: ReadonlyMap<string, string> }) {
  const values = useVars();
  const text = command.replace(/\{([^{}]+)\}/g, (token, name: string) =>
    Object.hasOwn(values, name) ? values[name] ?? token : defaults.get(name) ?? token);
  return <span className="cmd"><InlineCommand>{text}</InlineCommand></span>;
}

function legacyCountdown(element: Element, key: number) {
  const deadline = element.getAttribute("datetime") || "";
  if (!Number.isFinite(Date.parse(deadline))) return null;
  return <span key={key} id={element.id || undefined} data-countdown="true">
    <Countdown to={deadline} label={element.textContent} finishedLabel={element.getAttribute("data-zero") || undefined}/>
  </span>;
}

function previousBlocks(html: string, scope: string): ReactNode[] {
  const template=document.createElement("template");
  template.innerHTML=html;
  const variables = new Map(Array.from(template.content.querySelectorAll(".wiki-variables [data-variable]"))
    .map(field => [field.getAttribute("data-variable") || "", field.getAttribute("data-default") || ""]));
  return Array.from(template.content.childNodes,(node,index)=>{
    if(!(node instanceof Element))return node.textContent;
    const content=node.textContent||"";
    const id=node.id||undefined;
    const blockScope = scope + "-" + index;
    const drawing = drawingFromMarkup(node);
    if (drawing) return <div key={index} id={id}>{drawing}</div>;
    if (node.matches('.wiki-tabs')) {
      const labels = new Map<string, number>();
      const tabs = Array.from(node.querySelectorAll(':scope > .wiki-tab')).map((tab, tabIndex) => {
        const heading = tab.querySelector(':scope > :is(h2,h3,h4,h5,h6)');
        const label = heading?.textContent?.trim() ?? '';
        heading?.remove();
        const name = label.normalize("NFC").toLowerCase();
        const occurrence = (labels.get(name) || 0) + 1;
        labels.set(name, occurrence);
        return { label, value: JSON.stringify([name, occurrence]), content: <div>{previousBlocks(tab.innerHTML, blockScope + "-" + tabIndex)}</div> };
      }).filter(tab => tab.label);
      if (tabs.length) return <div className="wiki-tabs" key={index} id={id}><SyncedTabs group={node.getAttribute("data-sync") || id || blockScope} tabs={tabs}/></div>;
    }
    if (node.matches("ul[data-reader-tasks], ol[data-reader-tasks], .wiki-reader-tasks")) {
      const items = Array.from(node.querySelectorAll(":scope > li"), item => item.textContent.trim()).filter(Boolean);
      if (items.length) return <div key={index} id={id} data-reader-tasks="true"><ReaderTasks id={blockScope} items={items}/></div>;
    }
    if (node.matches(".wiki-steps")) {
      const steps = Array.from(node.querySelectorAll(":scope > .wiki-step"), (step, stepIndex) => {
        const heading = step.querySelector(":scope > :is(h2,h3,h4,h5,h6)");
        const title = heading?.textContent || "";
        heading?.remove();
        const body = step.querySelector(":scope > .wiki-item-body")?.innerHTML ?? step.innerHTML;
        return { title, body: previousBlocks(body, blockScope + "-" + stepIndex) };
      });
      if (steps.length) return <div className="wiki-steps grid" key={index} id={id}><Steps items={steps}/></div>;
    }
    if (node.matches("time[data-countdown]")) {
      const countdown = legacyCountdown(node, index);
      if (countdown) return countdown;
    }
    if (node.matches("span[data-glossary]")) {
      return <span key={index} id={id}><Term def={node.getAttribute("data-glossary") || ""}>{content}</Term></span>;
    }
    if (node.matches("code.cmd")) return <div key={index} id={id}><LegacyCommand command={content} defaults={variables}/></div>;
    if (node.matches(".wiki-variables")) {
      const fields = Array.from(node.querySelectorAll("[data-variable]")).flatMap(field => {
        const name = field.getAttribute("data-variable") || "";
        return name ? [{ name, label: field.textContent.trim() || name }] : [];
      });
      if (fields.length) return <div key={index} id={id} className="flex flex-wrap gap-2">
        {fields.map(({name, label}, fieldIndex) => <VarInput key={fieldIndex} name={name} label={label} fallback={variables.get(name)}/>)}
      </div>;
    }
    if (node.matches("figure.wiki-gallery")) {
      const images = Array.from(node.querySelectorAll(":scope > figure")).flatMap<GalleryItem>(figure => {
        const image = figure.querySelector("img");
        const src = image?.getAttribute("src") || "";
        return image && safeLink(src) ? [{ src, alt: image.alt, kind: "editor",
          caption: figure.querySelector("figcaption")?.textContent || image.alt }] : [];
      });
      const mode = node.getAttribute("data-gallery") === "carousel" ? "carousel" : "grid";
      if (images.length) return <div key={index} id={id} data-gallery={mode}><Gallery mode={mode} items={images}/></div>;
    }
    if (node.matches(".wiki-columns")) {
      const columns = Array.from(node.querySelectorAll(":scope > .wiki-column"));
      if (columns.length) return <div key={index} id={id}><Columns count={columns.length}>{columns.map((column, columnIndex) =>
        <div key={columnIndex}>{previousBlocks(column.innerHTML, blockScope + "-" + columnIndex)}</div>)}</Columns></div>;
    }
    if (node.matches(".wiki-faq")) {
      const items = Array.from(node.querySelectorAll(":scope > details")).flatMap((detail, itemIndex) => {
        const question = detail.querySelector(":scope > summary");
        if (!question) return [];
        const q = question.textContent;
        question.remove();
        return [{ q, a: previousBlocks(detail.querySelector(":scope > .wiki-item-body")?.innerHTML ?? detail.innerHTML, blockScope + "-" + itemIndex), open: detail.hasAttribute("open") }];
      });
      if (items.length) return <div key={index} id={id}><Faq items={items}/></div>;
    }
    if (node.matches("p:not([style],[class])") && (node.querySelector(":scope > :is([data-spoiler],[data-glossary],code.cmd,time[data-countdown],[data-math=inline],[data-badge])") || (variables.size && content.includes("{")))) {
      return <p key={index} id={id}>{Array.from(node.childNodes, (child, childIndex) => {
        if (child instanceof Element) {
          if (child.matches("[data-spoiler]")) return <span key={childIndex} data-spoiler="true"><InlineSpoiler>{child.textContent}</InlineSpoiler></span>;
          if (child.matches("[data-glossary]")) return <Term key={childIndex} def={child.getAttribute("data-glossary") || ""}>{child.textContent}</Term>;
          if (child.matches("code.cmd")) return <LegacyCommand key={childIndex} command={child.textContent} defaults={variables}/>;
          if (child.matches("[data-math=inline]")) return <MathInline key={childIndex} tex={child.textContent}/>;
          if (child.matches("[data-badge]")) {
            const style = child.getAttribute("data-badge");
            const tone = style === "success" || style === "warning" || style === "danger" || style === "info" || style === "accent" ? style : style === "error" ? "danger" : "muted";
            return <Badge key={childIndex} tone={tone}>{child.textContent}</Badge>;
          }
          if (child.matches("time[data-countdown]")) {
            const countdown = legacyCountdown(child, childIndex);
            if (countdown) return countdown;
          }
          return <span key={childIndex} dangerouslySetInnerHTML={{__html:child.outerHTML}}/>;
        }
        return (child.textContent || "").split(/(\{[^{}]+\})/g).map((text, partIndex) => {
          const name = text.slice(1, -1);
          return text.startsWith("{") && text.endsWith("}") && variables.has(name)
            ? <Var key={childIndex + "-" + partIndex} name={name} fallback={variables.get(name)}/>
            : text;
        });
      })}</p>;
    }
    const diagram=node.getAttribute("data-diagram");
    if(diagram==="mermaid"||diagram==="plantuml")return <div key={index} id={id}><Diagram source={content} engine={diagram==="mermaid"?"Mermaid":"PlantUML"}/></div>;
    const math=node.getAttribute("data-math");
    if(math==="inline")return <span key={index} id={id}><MathInline tex={content}/></span>;
    if(math==="block")return <div key={index} id={id}><MathBlock tex={content}/></div>;
    const kind=node.getAttribute("data-callout") ?? (node.matches(".hint") ? ["info","success","warning","error"].find(variant=>node.classList.contains(variant)) : undefined);
    if(kind&&["info","success","warning","error","custom"].includes(kind)){
      const title=node.querySelector("summary,.wiki-callout-title,strong");
      const body=node.querySelector(".hint-body") ?? node.cloneNode(true) as Element;
      if(!body.matches(".hint-body"))body.querySelector("summary,.wiki-callout-heading,strong")?.remove();
      const tone=kind==="success"||kind==="warning"||kind==="error"||kind==="custom"?kind:"info";
      return <div key={index} id={id}><Callout kind={tone} title={title?.textContent||""} accent={node.getAttribute("data-color") ?? undefined} icon={node.getAttribute("data-icon") ?? undefined}
        collapsible={node.matches("details")} defaultOpen={node.hasAttribute("open")}>
        <div className="hint-body">{previousBlocks(body.innerHTML, blockScope)}</div>
      </Callout></div>;
    }
    if (node.matches("blockquote")) {
      return <blockquote key={index} id={id}>{previousBlocks(node.innerHTML, blockScope)}</blockquote>;
    }
    if (node.matches("details.wiki-spoiler, details.wiki-api")) {
      const summary = node.querySelector(":scope > summary");
      const body = node.querySelector(":scope > .spoiler-body, :scope > .wiki-api-body");
      const topic = node.matches(".wiki-api");
      const path = node.getAttribute("data-path") ?? "";
      let address = "";
      if (topic && /^\/(?!\/)/.test(path)) {
        try {
          const base = new URL(node.getAttribute("data-base-url") ?? "");
          if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password) address = base.origin + path;
        } catch {}
      }
      const fallback = node.cloneNode(true) as Element;
      fallback.querySelector(":scope > summary")?.remove();
      return <details key={index} id={id} className={topic ? "wiki-api" : "wiki-spoiler"} open={node.hasAttribute("open")}>
        <summary dangerouslySetInnerHTML={{__html:summary?.innerHTML ?? ""}}/>
        <div className={topic ? "wiki-api-body" : "spoiler-body"}>
          {address && <CopyButton text={address}/>}
          {previousBlocks(body?.innerHTML ?? fallback.innerHTML, blockScope)}
        </div>
      </details>;
    }
    if (node.matches(".wiki-card-grid")) {
      const columns = Number(node.getAttribute("data-columns"));
      return <div key={index} id={id} className="wiki-card-grid" data-columns={[2,3,4].includes(columns) ? columns : undefined}>
        {previousBlocks(node.innerHTML, blockScope)}
      </div>;
    }
    if(node.matches(".wiki-page-embed[data-page-id]"))return <div key={index} className="wiki-page-embed">
      <PageEmbed label={content} title="" summary="" pageId={node.getAttribute("data-page-id") ?? ""} space={node.getAttribute("data-embed-space") ?? "main"}/>
    </div>;
    const search = node.matches('[data-wiki-search="true"]') ? node : node.querySelector(':scope > [data-wiki-search="true"]:only-child');
    if(search && search.textContent === content)return <div key={index} id={id}><SearchField placeholder={content}/></div>;
    if(node.matches(".wiki-code-file,.wiki-code-group,.wiki-code-tabs,pre")){
      const documents = node.matches(".wiki-code-group,.wiki-code-tabs") ? [...node.querySelectorAll(":scope > .wiki-code-file")] : [node];
      const files = documents.map((file): CodeFile => {
        const lang = file.getAttribute("data-language") || [...(file.querySelector("code")?.classList ?? [])].find(value => value.startsWith("language-"))?.slice(9) || "text";
        const collapsed = file.getAttribute("data-collapsed");
        const filename = file.getAttribute("data-filename");
        const highlightedRanges = (file.getAttribute("data-highlight") || "").split(",").slice(0, 50).flatMap((chunk): [number, number][] => {
          const [start = 0, end = start] = chunk.split("-").map(Number);
          return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end >= start ? [[start, end]] : [];
        });
        return {
          code: file.querySelector("pre")?.textContent ?? file.textContent ?? "",
          lang,
          ...(filename ? { name: filename } : {}),
          lineNumbers: file.getAttribute("data-line-numbers") === "true",
          wrap: file.getAttribute("data-wrap") === "true",
          stripDiffMarkers: lang === "diff",
          highlightedRanges,
          ...(collapsed === "true" || collapsed === "auto" ? { fold: collapsed === "true" ? 8 : 24 } : {}),
        };
      });
      if(files.length)return <div key={index} id={id}><CodeBlock files={files} download={!node.matches("pre")} wrapToggle={!node.matches("pre")}/></div>;
    }
    if (node.matches('table')) return <div key={index} className="tx-scroll-x" dangerouslySetInnerHTML={{__html:node.outerHTML}}/>;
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

export function ArticleContent({html,internal=false,pageKey=window.location.pathname}:{html:string;internal?:boolean;pageKey?:string}) {
  return <>{splitEditorial(html, internal).map(({html:chunk,block},index)=>block?
    <PublishedBlock key={index} block={block} internal={internal}/>:
    <div key={index}>{previousBlocks(chunk || "", "legacy:" + pageKey + ":" + index)}</div>)}</>;
}
