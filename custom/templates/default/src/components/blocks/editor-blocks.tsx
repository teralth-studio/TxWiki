import type { ReactNode } from "react";
import { ListBlock } from "./list-block";
import { tableCells, tableDimensions } from "@/data/admin/table-cells";
import { Anchor, ArrowRight, AudioLines, ExternalLink, FileText, Globe, Layers, Lock, Play, Search, Star, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useOptionalPrefs, useT } from "@/lib/prefs";
import { useQuery } from "@tanstack/react-query";
import { useOptionalSearchDialog } from "@/components/wiki/shell";
import { readPageEmbed } from "@wiki-client/endpoints";
import { CopyButton } from "@/components/common/ui";
import { Badge, Callout, CardGrid, Changelog, Columns, CopyableBlock, Countdown, Faq, FileTree, Heading, InlineSpoiler, LinkCard, Steps, SyncedTabs, Term, useVars, Var, VarInput, type CalloutKind } from "./basic";
import { inlineSlots, slotCount } from "@/data/admin/nested-blocks";
import { CodeBlock, InlineCommand, Kbd } from "./code";
import { Attachments, Compare, Figure, Gallery, Hotspots, MediaUnavailable, type GalleryItem } from "./media";
import { Diagram, Endpoint, MathBlock, MathInline, OpenApiGroup, type EndpointDef } from "./data";

/**
 * Single source of truth for every element the editor can insert.
 * The admin editor canvas and the public wiki both render through EditorBlockView,
 * so an element looks the same wherever it appears. Add or remove elements here only.
 */
type V = Record<string, string>;
type T = (s: string) => string;

/* ---------- Elements that had no public component yet ---------- */
export function ActionButton({ label, href, editing }: { label: ReactNode; href: string; editing?: boolean }) {
  const Tag = editing ? "span" : "a";
  return (
    <Tag {...(editing ? {} : { href, target: "_blank", rel: "noreferrer" })} className="tx-plain inline-flex items-center gap-2 rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
      {label}<ArrowRight className="size-4" aria-hidden />
    </Tag>
  );
}
export function SearchField({ placeholder, editing }: { placeholder: ReactNode; editing?: boolean }) {
  const search=useOptionalSearchDialog();
  const interactive=Boolean(search && !editing);
  const Tag=interactive ? "button" : "span";
  return (
    <Tag {...(interactive ? { type:"button",onClick:()=>search?.openSearch() } : {})}
      className="inline-flex w-full max-w-sm items-center gap-2.5 rounded-md border border-input bg-card px-3 py-2 text-left text-sm text-muted-foreground">
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{placeholder}</span>
      <Kbd>Ctrl</Kbd><Kbd>K</Kbd>
    </Tag>
  );
}
export function InternalNote({ children, inline }: { children: ReactNode; inline?: boolean }) {
  const t = useT();
  if (inline) return <span className="inline-flex items-center gap-1.5 rounded border border-dashed border-border-strong bg-muted px-1.5 py-px text-[0.86em]"><Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden /><span className="sr-only">{t("Nota interna")}: </span>{children}</span>;
  return (
    <aside className="rounded-md border border-dashed border-border-strong bg-muted/60 px-4 py-3 text-[0.94rem]">
      <p className="tx-label flex items-center gap-1.5"><Lock className="size-3.5" aria-hidden />{t("Nota interna")} · {t("solo visible para editores")}</p>
      <div className="mt-1.5">{children}</div>
    </aside>
  );
}
export function AnchorMark({ id }: { id: string }) {
  return <span id={id} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 font-mono text-xs text-muted-foreground"><Anchor className="size-3" aria-hidden />#{id}</span>;
}
export function Expression({ expr, result }: { expr: string; result: string }) {
  return <span className="inline-flex items-baseline gap-2 rounded border bg-code px-1.5 py-px font-mono text-[0.86em]"><span className="text-muted-foreground">{`{{ ${expr} }}`}</span><span aria-hidden className="text-muted-foreground">=</span><span className="font-medium text-link">{result}</span></span>;
}
function VariableExpression({ source, fallback }: { source: string; fallback: string }) {
  const values=useVars();
  const name=source.trim().replace(/^\{\{\s*|\s*\}\}$/g,"");
  return <Expression expr={name} result={Object.hasOwn(values,name) ? values[name] ?? "" : fallback}/>;
}
export function IconGlyph({ label }: { label: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 align-middle"><span className="flex size-6 items-center justify-center rounded bg-tint text-link"><Star className="size-3.5" aria-hidden /></span>{label}</span>;
}
export function Drawing({ src, alt, caption }: { src?: string; alt: string; caption?: ReactNode }) {
  return (
    <figure>
      {src ? <img src={src} alt={alt} className="w-full rounded-md border bg-card" /> : (
        <svg viewBox="0 0 640 220" role="img" aria-label={alt} className="tx-art block w-full rounded-md border bg-card">
          <path d="M40 150c60-90 110-90 150-20s90 60 130-10 90-80 140-20 90 50 140 0" fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" />
          <path d="M70 180h500" stroke="var(--border-strong)" strokeWidth="2" strokeDasharray="6 8" />
          <circle cx="190" cy="130" r="7" fill="var(--warning)" /><circle cx="460" cy="100" r="7" fill="var(--success)" />
        </svg>
      )}
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}
export function PageEmbed({label,title,summary,icon:Icon=FileText,space="",pageId=""}:{label:string;title:string;summary:string;icon?:LucideIcon;space?:string;pageId?:string}) {
  const lang=useOptionalPrefs()?.lang||"en";
  const t=useT();
  const valid=/^[1-9]\d{0,19}$/.test(pageId)&&/^[a-z0-9-]{1,100}$/i.test(space);
  const page=useQuery({queryKey:["embed",space,pageId,lang],enabled:valid,retry:false,
    queryFn:({signal})=>readPageEmbed<{page:{title:string;slug:string;excerpt:string}}>(pageId,lang,{space,signal})});
  const item=page.data?.page;
  const href=item&&"/"+[space==="main"?"":space,item.slug].filter(Boolean).map(part=>encodeURIComponent(part)).join("/");
  return <aside className="rounded-md border border-l-2 border-l-primary bg-card p-4">
    <p className="tx-label flex items-center gap-1.5"><Icon className="size-3.5" aria-hidden/>{label}</p>
    <p className="mt-1.5 font-semibold">{item?.title||title}</p>
    <p className="mt-1 text-sm text-muted-foreground">{item?.excerpt||summary}</p>
    {href&&<a className="mt-2 inline-block text-sm font-medium text-link" href={href}>{t("Abrir página")} →</a>}
    {page.isFetching&&<div className="tx-skel h-5" role="status"/>}
    {page.isError&&<p role="status">{t("La página no existe.")}</p>}
  </aside>;
}
export function EmbedFrame({ provider, title, url, restricted }: { provider: string; title: string; url: string; restricted?: boolean }) {
  const t = useT();
  const host = url.replace(/^https?:\/\//, "").split("/")[0] ?? url;
  const head = (
    <div className="flex items-center gap-2.5 border-b bg-muted/50 px-3.5 py-2">
      <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</span>
      <span className="shrink-0 rounded-full border bg-card px-2 py-px font-mono text-[0.7rem] text-muted-foreground">{provider}</span>
    </div>
  );
  let href="";
  let frame="";
  try{
    const parsed=new URL(url);
    if(!parsed.username&&!parsed.password&&["https:","http:"].includes(parsed.protocol))href=parsed.href;
    if(!restricted&&parsed.protocol==="https:"&&href&&(!parsed.port||parsed.port==="443")){
      if(provider==="YouTube"){
        const watch=parsed.hostname==="youtu.be"?parsed.pathname.slice(1):["www.youtube.com","youtube.com","www.youtube-nocookie.com"].includes(parsed.hostname)?parsed.searchParams.get("v")||parsed.pathname.split("/embed/")[1]:"";
        if(watch&&/^[A-Za-z0-9_-]{11}$/.test(watch))frame="https://www.youtube-nocookie.com/embed/"+watch;
      }else if(["player.vimeo.com","www.google.com","maps.google.com","discord.com"].includes(parsed.hostname))frame=href;
    }
  }catch{}
  return <figure className="overflow-hidden rounded-md border bg-card">
    {head}
    {frame?<iframe title={title||provider} src={frame} className="aspect-video w-full" loading="lazy" sandbox="allow-scripts allow-same-origin allow-presentation" allow="fullscreen; picture-in-picture" referrerPolicy="no-referrer"/>:
      href?<p className="flex items-center gap-2 px-3.5 py-3 text-sm"><ExternalLink className="size-4 shrink-0" aria-hidden/><a href={href} target="_blank" rel="noreferrer" className="min-w-0 break-all">{url}</a></p>:
      <p className="border-t px-3.5 py-2 text-sm text-muted-foreground">{t("Este medio no está disponible.")}</p>}
    <figcaption>{t("Contenido externo")} · {host}</figcaption>
  </figure>;
}

/* ---------- Value helpers ---------- */
const lines = (s: string | undefined, fallback: string[]): string[] => {
  const l = (s ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  return l.length ? l : fallback;
};
const LANG: Record<string, string> = { TypeScript: "ts", JavaScript: "js", Python: "python", bash: "bash", JSON: "json", YAML: "yaml", HTML: "html", CSS: "css" };
const code = (v: V) => ({
  lang: LANG[v["Lenguaje"] ?? ""] ?? "ts",
  name: v["Nombre del archivo"]?.split(/[\\/]/).pop()?.replace(/^\.+/, "").slice(0, 120) || "example.ts",
  code: v["Contenido"] || 'const wiki = { title: "TxWiki" };\nexport default wiki;',
  lineNumbers: v["Números de línea"] === "true",
  wrap: v["Ajustar líneas"] === "true",
});
const extraCode = (v: V) => code({
  ...v, "Lenguaje":v["Lenguaje alternativo"]||"Python","Nombre del archivo":v["Archivo alternativo"]||"code",
  "Contenido":v["Contenido alternativo"] ?? "",
  "Ajustar líneas":v["Ajustar líneas del segundo archivo"] ?? "",
});
const endpoint = (v: V, t: T, full: boolean): EndpointDef => ({
  method: (["GET", "POST", "PUT", "PATCH", "DELETE"].includes(v["Método"] ?? "") ? v["Método"] : "GET") as EndpointDef["method"],
  path: v["Ruta"] || "/api/v1/pages/{id}",
  summary: v["Contenido"] || t("Devuelve una página publicada."),
  ...(full ? {
    params: [{ name: "id", in: "path", type: "string", required: true, text: t("Identificador de la página") }, { name: "lang", in: "query", type: "string", text: t("Idioma del contenido.") }],
    responses: [{ status: 200, text: t("Página encontrada."), body: '{ "id": 482, "title": "Instalación" }' }, { status: 404, text: t("La página no existe."), body: '{ "error": "not_found" }' }],
  } : {}),
});
const callout = (kind: CalloutKind, title: string, text: string): BlockRenderer => (v, t, edit, _id, slot) =>
  <Callout kind={kind} icon={v["Icono"]} title={edit ? edit("Título", v["Título"] ?? "") : v["Título"] || t(title)}>
    <p className="whitespace-pre-line">{edit ? edit("Contenido", v["Contenido"] ?? "", true) : v["Contenido"] || t(text)}</p>{slot?.("body")}
  </Callout>;
const heading = (level: 1 | 2 | 3 | 4 | 5 | 6) => (v: V, t: T, edit?: EditValue) => {
  const value = v["Título"] ?? v["Contenido"] ?? "";
  return <Heading level={level} {...(edit ? { editable: edit("Título",value) } : {})}>
    {value || t("Título de nivel") + " " + level}
  </Heading>;
};
const image = (v: V, t: T) => ({ alt: v["Texto alternativo"] || t("Panel del espacio con tres tarjetas de métricas y una gráfica"), caption: v["Pie de imagen"] || t("Portada de un espacio") });
const embed = (provider: string) => (v: V, t: T) => <EmbedFrame provider={provider} title={v["Título"] || provider} url={v["URL"] || ""} restricted={v["Restringir incrustación"] === "true"} />;
const EMBEDS = ["URL genérica", "YouTube", "SoundCloud", "Loom", "GitHub Gist", "Framer", "CodePen", "Dribbble", "Trello", "Typeform", "Google Docs", "Google Sheets", "Google Slides", "Google Forms", "Arcade", "Figma", "Formspree", "HowdyGo", "Jira"];

/* ---------- Registry: one renderer per insertable element ---------- */
type EditValue = (field: string, value: string, multiline?: boolean, label?: string, serialize?: (value: string) => string, storageField?: string, slot?: string) => ReactNode;

function editorList(value: string | undefined, edit: EditValue, key = "Contenido") {
  const items = (value ?? "").split("\n");
  return items.map((item, index) => edit(key, item, false, undefined, next =>
    items.map((line, position) => position === index ? next : line).join("\n"),undefined,String(index)));
}

function itemBody(values: V, edit?: EditValue, legacyBodies?: string[]) {
  let parts: Record<string, string> = {};
  try {
    const stored: unknown=JSON.parse(values["Textos"]||"{}");
    if (stored && typeof stored==="object" && !Array.isArray(stored)) {
      parts=Object.fromEntries(Object.entries(stored).filter(([key,value])=>/^\d{1,4}$/.test(key)&&typeof value==="string"));
    }
  } catch {}
  return (index:number,fallback:string) => {
    const value=parts[index]??(legacyBodies ? legacyBodies[index] : values["Contenido"]);
    const published = value ?? fallback;
    return edit ? edit("Contenido",value??"",true,undefined,next=>JSON.stringify({...parts,[index]:next}),"Textos",String(index))
      : published ? <span className="whitespace-pre-line">{published}</span> : null;
  };
}

function media(value:string|undefined) {
  if(!value||/[\u0000-\u0020\\]/.test(value)||value.startsWith("//"))return "";
  if(/^\/media\/[a-z0-9_-]+\.(png|jpe?g|gif|webp)$/i.test(value))return value;
  try {const url=new URL(value);return url.protocol==="https:"&&!url.username&&!url.password?url.href:"";}catch{return "";}
}
function galleryItems(values:V,t:T):GalleryItem[]{
  const images=lines(values["URL"],[]).slice(0,20).map(line=>{
    const [src,caption]=line.split("|");
    return {src:media(src?.trim()),kind:"dashboard" as const,alt:caption?.trim()||values["Texto alternativo"]||t("Imagen"),caption:caption?.trim()||""};
  }).filter(item=>item.src);
  return images;
}
function documentEndpoints(source:string|undefined){
  if(!source)return [];
  try{
    const spec=JSON.parse(source);
    const result:EndpointDef[]=[];
    for(const [path,data] of Object.entries(spec.paths||{}).slice(0,80)){
      if(!data||typeof data!=="object"||!path.startsWith("/"))continue;
      for(const [verb,item] of Object.entries(data)){
        if(!["get","post","put","patch","delete"].includes(verb)||!item||typeof item!=="object")continue;
        const text=(item as {summary?:unknown;description?:unknown}).summary || (item as {description?:unknown}).description;
        result.push({method:verb.toUpperCase() as EndpointDef["method"],path:path.slice(0,500),summary:typeof text==="string"?text.slice(0,1000):""});
      }
    }
    return result;
  }catch{return [];}
}
export type RenderSlot = (slot: string, label?: string) => ReactNode;
type Slots = Record<string, unknown>;
type BlockRenderer = (v: V, t: T, edit: EditValue | undefined, blockId: string, slot?: RenderSlot, slots?: Slots) => ReactNode;

function itemLabels(labels: string[], slots?: Slots) {
  return Array.from({length: Math.max(labels.length,slotCount(slots))}, (_, index) =>
    labels[index] || String(index + 1));
}

const RENDER: Record<string, BlockRenderer> = {
  "Párrafo": (v, t, edit) => <p>{edit ? edit("Contenido", v["Contenido"] ?? v["Título"] ?? "", true) : v["Contenido"] || v["Título"] || t("Organiza el conocimiento de tu equipo en espacios y páginas.")}</p>,
  "Título H1": heading(1), "Título H2": heading(2), "Título H3": heading(3), "Título H4": heading(4), "Título H5": heading(5), "Título H6": heading(6),
  "Lista con viñetas": (values, _t, _edit, blockId) => <ListBlock values={values} kind="bullets" blockId={blockId}/>,
  "Lista numerada": (values, _t, _edit, blockId) => <ListBlock values={values} kind="numbers" blockId={blockId}/>,
  "Lista de tareas": (values, _t, _edit, blockId) => <ListBlock values={values} kind="tasks" blockId={blockId}/>,
  "Divisor": () => <hr />,
  "Cita": (v, t, edit, _id, slot) => <blockquote><p>{edit ? edit("Contenido", v["Contenido"] ?? "", true) : v["Contenido"] || t("La documentación es la memoria del equipo.")}</p>{slot?.("body")}</blockquote>,
  "Columnas": (v, t, edit, _id, slot, slots) => {
    const content=(v["Contenido"] ?? "").split("\n");
    const body=itemBody(v,edit,content);
    const count=Math.min(4,Math.max(2,Number.parseInt(v["Número de columnas"] ?? "",10) || 2,slotCount(slots)));
    const total=Math.max(count,content.length);
    return <Columns count={count}>{Array.from({length:total},(_,index)=>{
      const field=body(index,content[index] ?? "");
      return <div key={index}>
        {field && <p>{field}</p>}
        {index < 4 && slot?.(String(index),t("Columna")+" "+(index+1))}
      </div>;
    })}</Columns>;
  },
  "Tabs": (v, t, edit, id, slot, slots) => {
    const body=itemBody(v,edit);
    const labels=itemLabels(lines(v["Elementos"],["npm","bun","pnpm"]),slots);
    if(edit)return <Faq editQuestion={index=>edit("Elementos",labels[index]??"",false,t("Pestaña"),undefined,undefined,String(index))}
      items={labels.map((label,index)=>({q:label,a:<><p>{body(index,"")}</p>{slot?.(String(index),label)}</>}))}/>;
    return <SyncedTabs group={v["Título"]||id} tabs={labels.map((label,index)=>({
      label, ...(!v["Título"] || labels.indexOf(label)!==labels.lastIndexOf(label) ? {value:String(index)} : {}),
      content: <><p>{body(index,slots?.[index] ? "" : t("Contenido de la pestaña")+" "+label+".")}</p>{slot?.(String(index),label)}</>,
    }))}/>;
  },
  "Acordeón": (v, t, edit, _id, slot, slots) => {
    const defaults=[v["Título"]||t("¿Quién puede editar una página?"),t("¿Se guardan versiones anteriores?")];
    const titles=edit && v["Elementos"]!==undefined ? v["Elementos"].split("\n") : lines(v["Elementos"],defaults);
    const questions=edit&&titles.map((title,index)=>edit("Elementos",title,false,t("Pregunta"),undefined,undefined,String(index)));
    const body=itemBody(v,edit);
    return <Faq {...(questions ? {editQuestion:(index:number)=>questions[index]} : {})}
      items={itemLabels(titles,slots).map((q,index)=>({q,a:<>{body(index,slots?.[index] ? "" : t("Respuesta de ejemplo que se muestra al desplegar."))}{slot?.(String(index),q)}</>}))}/>;
  },
  "Pasos": (v, t, edit, _id, slot, slots) => {
    const titles=edit ? (v["Elementos"]??"").split("\n") : lines(v["Elementos"],[t("Crea el espacio"),t("Añade la primera página"),t("Publica")]);
    const names=edit&&editorList(v["Elementos"],edit,"Elementos");
    const body=itemBody(v,edit);
    return <Steps {...(names ? {editTitle:(index:number)=>names[index]} : {})}
      items={itemLabels(titles,slots).map((title,index)=>({title,body:<>{body(index,slots?.[index] ? "" : t("Descripción breve del paso."))}{slot?.(String(index),title)}</>}))}/>;
  },
  "Desplegable": (v, t, edit, _id, slot) => <Faq
    {...(edit ? { editQuestion: () => edit("Título", v["Título"] ?? "") } : {})}
    items={[{
      q: v["Título"] || t("Desplegable"),
      a: <><p className="whitespace-pre-wrap">{edit ? edit("Contenido", v["Contenido"] ?? "", true) : v["Contenido"]}</p>{slot?.("body")}</>,
    }]}/>,
  "Changelog": (v, _t, edit) => edit ? <div className="space-y-2 border-l pl-5">
    <p className="font-mono font-semibold">{edit("Título",v["Título"]??"")}</p>
    <div>{edit("Elementos",v["Elementos"]??v["Contenido"]??"",true)}</div>
  </div> : <Changelog entries={[{
    version:v["Título"]||"",date:v["Fecha"]||"",
    items:lines(v["Elementos"]||v["Contenido"],[]).map(text=>({type:"changed",text})),
  }]}/>,
  "Aviso": (v,t,edit,_id,slot) => {
    const selected=v["Variante"];
    const kind=selected==="warning"||selected==="success"||selected==="error"?selected:"info";
    return <Callout kind={kind} icon={v["Icono"]} title={edit ? edit("Título",v["Título"]??"") : v["Título"]||t("Aviso")}><p className="whitespace-pre-line">{edit ? edit("Contenido",v["Contenido"]??"",true) : v["Contenido"]||""}</p>{slot?.("body")}</Callout>;
  },
  "Callout info": callout("info", "Antes de comenzar", "Necesitas acceso de editor para publicar cambios en este espacio."),
  "Callout success": callout("success", "Todo listo", "La página se publicó correctamente."),
  "Callout warning": callout("warning", "Atención", "Este cambio afecta a todas las páginas del espacio."),
  "Callout error": callout("error", "Acción no permitida", "No se pudo completar la operación."),
  "Badge": (v, t, edit) => <p><Badge tone="accent">{edit ? edit("Título",v["Título"]??v["Contenido"]??"") : v["Título"] || v["Contenido"] || t("Nuevo")}</Badge></p>,
  "Árbol de archivos": (v, _t, edit) => edit ? <div className="rounded-md border p-4 font-mono">{edit("Contenido",v["Contenido"]??"",true)}</div>
    : <FileTree nodes={v["Contenido"] ? lines(v["Contenido"], []).map((name) => ({ name })) : [{ name: "docs", children: [{ name: "guia", children: [{ name: "instalacion.md", highlight: true }, { name: "primeros-pasos.md" }] }, { name: "navigation.json" }] }, { name: "README.md" }]} />,
  "Texto copiable": (v, _t, edit) => edit ? <p><code>{edit("Contenido",v["Contenido"]??"",true)}</code></p> : <CopyableBlock text={v["Contenido"] || "https://docs.txwiki.example/main/instalacion"} />,
  "Botón de copiar": (v, t, edit) => <p className="flex flex-wrap items-center gap-2"><code>{edit ? edit("Contenido",v["Contenido"]??"",true) : v["Contenido"] || "txw_live_3f9a8c1d"}</code>{edit ? edit("Título",v["Título"]??"") : <CopyButton text={v["Contenido"] || "txw_live_3f9a8c1d"} label={v["Título"] || t("Copiar")}/>}</p>,
  "Definición de glosario": (v, t, edit) => <p>{edit
    ? <><span className="underline decoration-dotted">{edit("Título",v["Título"]??"")}</span>{" "}{edit("Contenido",v["Contenido"]??"",true)}</>
    : <Term def={v["Contenido"] || t("Contenedor de páginas con su propio árbol, permisos y portada.")}>{v["Título"] || t("espacio")}</Term>}</p>,
  "Etiqueta de teclado": (v, _t, edit) => <p className="flex flex-wrap items-center gap-1.5">{edit ? <Kbd>{edit("Contenido",v["Contenido"]??"")}</Kbd> : (v["Contenido"] || "Ctrl+K").split("+").map((k, i) => <Kbd key={i}>{k.trim()}</Kbd>)}</p>,
  "Cuenta atrás": (v, t, edit) => <Countdown to={v["Contenido"] || "2027-01-01T00:00:00Z"} label={edit ? edit("Título",v["Título"]??"") : v["Título"] || t("Fin del mantenimiento")} />,
  "Nota interna de bloque": (v, t, edit) => <InternalNote><p>{edit ? edit("Contenido",v["Contenido"]??"",true) : v["Contenido"] || t("Revisar este apartado antes de publicar.")}</p></InternalNote>,
  "Nota interna en línea": (v, t, edit) => <p><InternalNote inline>{edit ? edit("Contenido",v["Contenido"]??"") : v["Contenido"] || t("pendiente de revisión")}</InternalNote></p>,
  "Bloque de código": (v, _t, edit, _id, slot) => <CodeBlock {...code(v)} {...(edit ? { editSource: () => edit("Contenido",v["Contenido"]??"",true) } : {})}
    fileContent={(_index,file)=>slot?.("body",file.name)}/>,
  "Conjunto de archivos": (v, _t, edit, _id, slot, slots) => {
    if(edit)return <div className="space-y-3">{[code(v),extraCode(v)].map((file,index)=>{
      const field=index===0?"Contenido":"Contenido alternativo";
      return <CodeBlock key={index} {...file} editSource={()=>edit(field,v[field]??"",true,undefined,undefined,undefined,String(index))}
        fileContent={()=>slot?.(String(index),file.name)}/>;
    })}</div>;
    return <CodeBlock wrapToggle files={[code(v), ...(v["Archivo alternativo"] || v["Contenido alternativo"] || slots?.["1"] ? [extraCode(v)] : [])]}
      fileContent={(index,file)=>slot?.(String(index),file.name)}/>;
  },
  "Tabla": (v, t, edit, _id, slot, slots) => {
    const dimensions = tableDimensions(v);
    let { columns, rows } = dimensions;
    for (const key of Object.keys(slots ?? {})) {
      const [row,column]=key.split(":");
      columns=Math.max(columns,Number(column)+1);
      if (row !== "h") rows=Math.max(rows,Number(row)+1);
    }
    const cells = tableCells(v);
    const heads = [t("Nombre"), t("Tipo"), t("Descripción")];
    const cell = (key: string, value: string, label: string) => edit ? edit("Celdas", value, false, label,
      next => JSON.stringify({ ...cells, [key]: next }),undefined,key) : value;
    const example = [["id", "string", t("Identificador de la página")], ["title", "string", t("Título visible")]];
    return <div className="tx-scroll-x"><table>
      <thead><tr>{Array.from({ length: columns }, (_, column) => <th key={column} scope="col">
        {edit ? cell("h:" + column, cells?.["h:" + column] ?? "", t("Encabezado {number}").replace("{number}",String(column+1))) : cells ? cells["h:" + column] ?? "" : heads[column] ?? `${t("Columna")} ${column + 1}`}
        {slot?.("h:"+column,t("Encabezado {number}").replace("{number}",String(column+1)))}
      </th>)}</tr></thead>
      <tbody>{Array.from({ length: rows }, (_, row) => <tr key={row}>
        {Array.from({ length: columns }, (_, column) => <td key={column}>
          {edit ? cell(row + ":" + column,cells?.[row + ":" + column] ?? v["Contenido"] ?? "",t("Fila {row}, columna {column}").replace("{row}",String(row+1)).replace("{column}",String(column+1))) : cells ? cells[row + ":" + column] ?? v["Contenido"] ?? "" : v["Contenido"] || example[row]?.[column] || "—"}
          {slot?.(row+":"+column,t("Fila {row}, columna {column}").replace("{row}",String(row+1)).replace("{column}",String(column+1)))}
        </td>)}
      </tr>)}</tbody>
    </table></div>;
  },
  "Ejemplo de API": (v, t) => <Endpoint def={endpoint(v, t, false)} />,
  "OpenAPI": (v, t) => <OpenApiGroup title="OpenAPI" source={v["Título"]||"JSON"} endpoints={documentEndpoints(v["Fuente OpenAPI"])}/>,
  "Diagrama Mermaid": (v) => <Diagram engine="Mermaid" source={v["Fuente Mermaid"] || "flowchart LR\n  Borrador --> Revisión --> Publicada"} />,
  "Fórmula TeX": (v) => <MathBlock tex={v["Expresión TeX"] || "E = mc^2"} />,
  "Fórmula en línea": (v) => <p><MathInline tex={v["Expresión TeX"] || "s = tf \\cdot idf"} /></p>,
  "Adjunto": (v) => <Attachments items={[{ name: v["Archivo"] || "", size: v["Tamaño del archivo"] ? (Number(v["Tamaño del archivo"])/1024).toFixed(1)+" KB" : "", kind: "file", ...(v["Adjunto URL"]?{url:v["Adjunto URL"]}:{}) }]} />,
  "Imagen de bloque": (v,t,edit) => {const src=media(v["Vista local"]||v["URL"]);return src?<Drawing src={src} {...image(v,t)} caption={edit ? edit("Pie de imagen",v["Pie de imagen"]??"") : image(v,t).caption}/>:<MediaUnavailable/>;},
  "Imagen en línea": (v,t) => {const src=media(v["Vista local"]||v["URL"]);return src?<img className="inline-block max-w-full align-middle" src={src} alt={image(v,t).alt}/>:<MediaUnavailable/>;},
  "Galería": (v,t) => {const items=galleryItems(v,t);return items.length?<Gallery items={items} mode={v["Modo"]==="carousel"?"carousel":"grid"}/>:<MediaUnavailable/>;},
  "Comparador antes/después": (v,t) => {const before=media(v["Vista local"]||v["URL"]),after=media(v["URL posterior"]);return before&&after?<Compare kind="dashboard" before={before} after={after} altBefore={v["Texto alternativo"]||t("Antes")} altAfter={v["Pie de imagen"]||t("Después")}/>:<MediaUnavailable/>;},
  "Puntos interactivos": (v,t,edit) => {
    const src=media(v["Vista local"]||v["URL"]);
    const points=(v["Contenido"] ?? "").split("\n").slice(0,30).flatMap((line,sourceIndex)=>{
      const [horizontal,vertical,title,text]=line.split("|");
      const x=Number(horizontal),y=Number(vertical);
      return horizontal?.trim()&&vertical?.trim()&&title&&Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=100&&y>=0&&y<=100
        ?[{x,y,title,text:text||"",sourceIndex}]:[];
    });
    return <>{src?<Hotspots kind="dashboard" alt={image(v,t).alt} src={src} points={points} editing={Boolean(edit)}/>:<MediaUnavailable/>}
      {edit && <p>{edit("Contenido",v["Contenido"] ?? "",true,t("Puntos (x | y | título | texto)"))}</p>}</>;
  },
  "Dibujo": (v, t) => <Drawing {...(v["Vista local"] ? { src: v["Vista local"] } : {})} alt={t("Dibujo a mano alzada")} caption={t("Dibujo")} />,
  "Enlace": (v, t, edit) => edit ? <p><span className="text-link underline">{edit("Título",v["Título"]??"")}</span> {edit("Descripción",v["Descripción"]??"")}</p> : <p><a href={v["Destino"] || "https://docs.txwiki.example"} target="_blank" rel="noreferrer">{v["Título"] || t("Documentación de TxWiki")}</a>{v["Descripción"] ? ` — ${v["Descripción"]}` : null}</p>,
  "Ancla": (v) => <p><AnchorMark id={(v["Título"] || v["Contenido"] || "seccion").toLowerCase().replace(/\s+/g, "-")} /></p>,
  "Enlace a una página": (v,t) => <PageEmbed label={t("Enlace a una página")} title={v["Título"]||""} summary="" space={v["Espacio"]||"main"} pageId={v["Página"]||""}/>,
  "Página incrustada": (v,t) => <PageEmbed label={t("Página incrustada")} title={v["Título"]||""} summary="" space={v["Espacio"]||"main"} pageId={v["Página"]||""}/>,
  "Contenido de otro espacio": (v,t) => <PageEmbed icon={Layers} label={t("Contenido de otro espacio")} title={v["Título"]||""} summary="" space={v["Espacio"]||"main"} pageId={v["Página"]||""}/>,
  "Tarjeta": (v, t, edit) => <LinkCard {...(edit ? { editing: true } : {})} title={edit ? edit("Título",v["Título"]??"") : v["Título"] || t("Guía de instalación")} text={edit ? edit("Descripción",v["Descripción"]??"",true) : v["Descripción"] || t("Requisitos y primeros pasos para poner en marcha tu instancia.")} href={v["Destino"] || "https://docs.txwiki.example/main/instalacion"} />,
  "Cuadrícula de tarjetas": (v, t, edit, _id, slot, slots) => {
    const body=itemBody(v,edit);
    const titles=edit ? (v["Elementos"]??"").split("\n") : lines(v["Elementos"],[t("Guía de instalación"),t("Referencia de API"),t("Copias de seguridad"),t("Permisos")]);
    const names=edit&&editorList(v["Elementos"],edit,"Elementos");
    return <CardGrid>{itemLabels(titles,slots).map((title,index)=><div key={index} className="min-w-0">
      <LinkCard title={names?.[index] ?? title} text={body(index,t("Descripción breve del destino."))} href="https://docs.txwiki.example" {...(edit?{editing:true}:{})}/>
      {slot?.(String(index),title)}
    </div>)}</CardGrid>;
  },
  "Botón": (v, t, edit) => <p><ActionButton {...(edit ? { editing: true } : {})} label={edit ? edit("Título",v["Título"]??"") : v["Título"] || t("Empezar ahora")} href={v["Destino"] || "https://docs.txwiki.example"} /></p>,
  "Campo visual de búsqueda": (v, t, edit) => <p><SearchField {...(edit?{editing:true}:{})} placeholder={edit ? edit("Contenido",v["Contenido"]??v["Título"]??"") : v["Contenido"] || v["Título"] || t("Buscar en la documentación…")} /></p>,
  "Emoji": (v, _t, edit) => <p><span className="text-2xl leading-none" role="img" aria-label={v["Título"] || "emoji"}>{edit ? edit("Contenido",v["Contenido"]??"") : v["Contenido"] || "🚀"}</span></p>,
  "Icono": (v, t, edit) => <p><IconGlyph label={edit ? edit("Título",v["Título"]??v["Contenido"]??"") : v["Título"] || v["Contenido"] || t("Destacado")} /></p>,
  "Comando en línea": (v, _t, edit) => <p>{edit ? <code>{edit("Contenido",v["Contenido"]??"")}</code> : <InlineCommand>{v["Contenido"] || "bun run dev"}</InlineCommand>}</p>,
  "Spoiler en línea": (v, t, edit) => <p>{edit ? <>{edit("Título",v["Título"]??"")} <code>{edit("Contenido",v["Contenido"]??"")}</code></> : <>{v["Título"] || t("La respuesta es")} <InlineSpoiler>{v["Contenido"] || t("un espacio por equipo")}</InlineSpoiler></>}</p>,
  "Expresión": (v) => <p><VariableExpression source={v["Contenido"] || "dominio"} fallback={v["Título"] || "—"}/></p>,
  "Variable": (v, t) => {
    const raw=v["Contenido"]?.trim()||"";
    const name=/^[a-z][a-z0-9_]{0,39}$/i.test(raw)?raw:"dominio";
    return <p className="flex flex-wrap items-center gap-2"><VarInput name={name} label={v["Título"]||raw||t("Dominio")}/><Var name={name}/></p>;
  },
  ...Object.fromEntries(EMBEDS.map((p) => [p, embed(p)])),
  "Referencia de API": (v, t) => <Endpoint def={endpoint(v, t, true)} defaultOpen />,
  "Código en varios lenguajes": (v, _t, edit, _id, slot, slots) => edit ? <div className="space-y-3">
    <CodeBlock {...code(v)} editSource={()=>edit("Contenido",v["Contenido"]??"",true,undefined,undefined,undefined,"0")} fileContent={()=>slot?.("0",v["Lenguaje"]||"TypeScript")}/>
    <CodeBlock {...extraCode(v)} editSource={()=>edit("Contenido alternativo",v["Contenido alternativo"]??"",true,undefined,undefined,undefined,"1")} fileContent={()=>slot?.("1",v["Lenguaje alternativo"]||"Python")}/>
  </div> : <SyncedTabs group="lang" tabs={[
    {label:v["Lenguaje"]||"TypeScript",content:<CodeBlock {...code(v)}
      fileContent={()=>slot?.("0",v["Lenguaje"]||"TypeScript")}/>},
    ...(v["Contenido alternativo"]||slots?.["1"]?[{label:v["Lenguaje alternativo"]||"Python",content:<CodeBlock
      {...extraCode(v)}
      fileContent={()=>slot?.("1",v["Lenguaje alternativo"]||"Python")}/> }]:[]),
  ]}/>,
};

export const EDITOR_BLOCK_NAMES: string[] = Object.keys(RENDER);
export function hasEditorBlock(name: string) { return Object.hasOwn(RENDER,name); }
/** Renders one editor element. Must be inside <Prose>. */
export function EditorBlockView({ name, values = {}, edit, translate, blockId = "list", renderSlot, slots }: {
  name: string; values?: V; edit?: EditValue; translate?: T; blockId?: string; renderSlot?: RenderSlot | undefined; slots?: Slots | undefined;
}) {
  const globalTranslate = useT();
  const t = translate || globalTranslate;
  const render = Object.hasOwn(RENDER,name) ? RENDER[name] : undefined;
  if (!render) return <p className="whitespace-pre-wrap">{values["Contenido"] || values["Título"] || name}</p>;
  const content=render(values, t, edit, blockId, renderSlot, slots);
  const supplementary=inlineSlots(name) ? null : renderSlot?.("body");
  return supplementary ? <div className="tx-block-with-content">{content}{supplementary}</div> : <>{content}</>;
}
