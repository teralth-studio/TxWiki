import DOMPurify from "dompurify";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { Editor } from "tinymce";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { toast } from "sonner";
import { api } from "@wiki-client/api";
import { ArticleContent, PublishedBlock } from "@/components/blocks/article-content";
import { Prose } from "@/components/blocks/basic";
import { INITIAL_BLOCKS, type BlockSpec, type EditorBlock } from "@/data/admin/blocks";
import { acceptsChild, maxNestedDepth, maxSlotBlocks } from "@/data/admin/nested-blocks";
import { useAdmin } from "@/lib/admin/prefs";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { BlockFields } from "./block-fields";
import { classicDocument } from "./classic-editor-document";
import { bindClassicBlockDrag } from "./classic-editor-drag";
import { isContentField } from "./classic-editor-fields";
import { blockSpecs, classicMenus, registerClassicMenus, tinySpanish } from "./classic-editor-menu";
import { isRichText, readEditorDocument } from "./editor-document";
import { loadEditor } from "./tiny-content";
import { OpenApiImport } from "./openapi-import";
import { Button, ConfirmDialog, Notice, download } from "./ui";
import "tinymce/skins/ui/oxide/skin.min.css";

const menuBar = "file edit view insert format tools table help";
const archiveResourcePrefix = "/uploads/txwiki-import-resource/";
type ArchiveImport = {
  pages: { id: string; path: string; title: string; html: string; resources: string[] }[];
  files: Record<string, { name: string; mime: string; bytes: string }>;
};

async function loadClassicRuntime() {
  const tiny = await loadEditor();
  await Promise.all([
    import("tinymce/plugins/advlist"), import("tinymce/plugins/charmap"), import("tinymce/plugins/fullscreen"),
    import("tinymce/plugins/link"), import("tinymce/plugins/searchreplace"), import("tinymce/plugins/table"),
    import("tinymce/plugins/wordcount"), import("tinymce/plugins/emoticons"),
    import("tinymce/plugins/emoticons/js/emojis.js"),
  ]);
  return tiny;
}

async function fileBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let output = "";
  for (let start = 0; start < bytes.length; start += 8192) {
    output += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(output);
}

type Props = {
  onChange?: () => void;
  initial?: EditorBlock[];
  renderDocument?: (blocks: EditorBlock[]) => string;
  onBlocksChange?: (blocks: EditorBlock[]) => void;
  onPendingChange?: (pending: boolean) => void;
};

type ComponentDialog = {
  block: EditorBlock;
  element: HTMLElement;
  spec: BlockSpec;
};

export function BlockEditor({ initial = INITIAL_BLOCKS, renderDocument, onBlocksChange, onPendingChange, onChange }: Props) {
  const { t, lang } = useAdmin();
  const cache = useQueryClient();
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const previewDialog = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const bookmark = useRef<ReturnType<Editor["selection"]["getBookmark"]> | null>(null);
  const pending = useRef(0);
  const translate = useRef(t);
  translate.current = t;
  const [records] = useState(() => classicDocument(key => translate.current(key), cache));
  const latest = useRef(initial);
  const lastHtml = useRef("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [component, setComponent] = useState<ComponentDialog | null>(null);
  const [remove, setRemove] = useState<ComponentDialog | null>(null);
  const [importer, setImporter] = useState<BlockSpec | null>(null);
  const [archive, setArchive] = useState<ArchiveImport | null>(null);
  const [archiveSelection, setArchiveSelection] = useState("all");
  const [preview, setPreview] = useState<EditorBlock[] | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [tool, setTool] = useState<{ name: string; result: string } | null>(null);
  const [focus, setFocus] = useState(false);
  const [working, setWorking] = useState(false);
  const space = (useSearch({ strict: false }) as { space?: string }).space || "main";
  const configuration = useQuery({
    queryKey: ["editor-capabilities", space],
    queryFn: ({ signal }) => api<{ capabilities: { sourceCode: boolean; internalNotes: boolean; iframe: boolean }; websiteImportConfigured?: boolean }>(
      "/api/admin/editor/capabilities", { space, signal }),
    retry: false,
  });
  const conf = configuration.data;

  function allowed(spec: BlockSpec) {
    if (spec.name.startsWith("Nota interna")) return Boolean(conf?.capabilities?.internalNotes);
    if (spec.name === "Importar sitio web") return Boolean(conf?.capabilities?.sourceCode && conf.websiteImportConfigured);
    if (["Código fuente", "Importar HTML", "Importar ZIP"].includes(spec.name)) return Boolean(conf?.capabilities?.sourceCode);
    if (spec.family === "Integraciones e incrustaciones") return Boolean(conf?.capabilities?.iframe);
    return true;
  }

  function sync(instance: Editor) {
    const html = instance.getContent();
    if (html === lastHtml.current) return;
    lastHtml.current = html;
    const blocks = records.fromEditor(html);
    latest.current = blocks;
    onBlocksChange?.(blocks);
    onChange?.();
  }

  function restore(instance: Editor) {
    instance.focus();
    if (bookmark.current) instance.selection.moveToBookmark(bookmark.current);
  }

  function insertMarkup(instance: Editor, html: string) {
    restore(instance);
    const template = document.createElement("template");
    template.innerHTML = html;
    if (!template.content.hasChildNodes()) return;
    const body = instance.getBody();
    let node: Node = instance.selection.getNode();
    while (node.parentNode && node.parentNode !== body && node !== body) node = node.parentNode;
    const empty = node instanceof HTMLElement && node.matches("p") && !node.textContent?.trim() && !node.querySelector(":not(br)");
    const tail = document.createElement("p");
    tail.append(document.createElement("br"));
    instance.undoManager.transact(() => {
      const first = template.content.firstChild;
      const last = template.content.lastChild;
      if (empty) node.parentNode?.replaceChild(template.content, node);
      else if (node.parentNode === body) body.insertBefore(template.content, node.nextSibling);
      else if (node === body) {
        const range = instance.selection.getRng();
        body.insertBefore(template.content, body.childNodes[range.startOffset] ?? null);
      } else body.append(template.content);
      const next = last?.nextSibling;
      if (next instanceof HTMLElement && next.getAttribute("contenteditable") !== "false") {
        instance.selection.setCursorLocation(next, 0);
      } else if (last?.parentNode === body) {
        body.insertBefore(tail, last.nextSibling);
        instance.selection.setCursorLocation(tail, 0);
      } else if (first instanceof HTMLElement) instance.selection.setCursorLocation(first, 0);
    });
    onContentChange(instance);
  }

  function onContentChange(instance: Editor) {
    instance.nodeChanged();
    sync(instance);
  }

  async function request<T>(action: () => Promise<T>) {
    if (++pending.current === 1) onPendingChange?.(true);
    try { return await action(); }
    finally { if (--pending.current === 0) onPendingChange?.(false); }
  }

  async function upload(name: string, file: File) {
    const body = new FormData();
    if (name === "Adjunto") {
      body.set("file", file);
      const result = await api<{ url: string; name: string; size: number }>("/api/admin/editor/attachments", { method: "POST", space, body });
      return { "Adjunto URL": result.url, Archivo: result.name, "Tamaño del archivo": String(result.size) };
    }
    if (!file.type.startsWith("image/")) throw new Error(t("Selecciona una imagen."));
    body.set("image", file);
    const result = await api<{ url: string }>("/api/admin/uploads", { method: "POST", body });
    return { "Vista local": result.url, Archivo: file.name };
  }

  function saveComponent(values: Record<string, string>, file: File | null) {
    return request(async () => {
      const instance = editor.current;
      if (!instance || !component || !allowed(component.spec)) return;
      const patch = file ? { ...values, ...await upload(component.spec.name, file) } : values;
      const block=records.blockFor(component.element);
      if (block && component.element.isConnected)
        replaceWidget(instance,component.element,{...block,values:{...block.values,...patch}});
      setComponent(null);
    });
  }

  function replaceWidget(instance: Editor, element: HTMLElement, block: EditorBlock) {
    instance.undoManager.transact(() => {
      element.insertAdjacentHTML("beforebegin", records.widget(block));
      element.remove();
    });
    onContentChange(instance);
  }

  function attachFile(element: HTMLElement, file: File) {
    const instance=editor.current;
    const block=records.blockFor(element);
    const spec=block && blockSpecs.get(block.name);
    if (!instance || !block || !spec || !allowed(spec)) return;
    return request(async () => {
      const patch=await upload(block.name,file);
      if (editor.current !== instance) return;
      const live=Array.from(instance.getBody().querySelectorAll<HTMLElement>("[data-editor-id]")).find(candidate =>
        candidate.dataset["editorId"] === block.id && !candidate.closest(".mce-offscreen-selection"));
      const current=live && records.blockFor(live);
      if (current && live) replaceWidget(instance,live,{...current,values:{...current.values,...patch}});
    }).catch(reason=>setError(reason.message));
  }

  function inlineInput(event: FormEvent<HTMLDivElement>) {
    const input=event.target;
    if (editor.current) sync(editor.current);
    if (!(input instanceof HTMLInputElement) || !input.hasAttribute("data-editor-upload")) return;
    const widget=input.closest<HTMLElement>("[data-editor-block]");
    const file=input.files?.[0];
    if (widget && file) attachFile(widget,file);
  }

  function drawInline(event: PointerEvent<HTMLDivElement>) {
    const canvas=event.target;
    if (!(canvas instanceof HTMLCanvasElement) || !canvas.hasAttribute("data-editor-drawing")) return;
    const widget=canvas.closest<HTMLElement>("[data-editor-block]");
    const block=widget && records.blockFor(widget);
    if (!widget || !block || pending.current) return;
    const init=event.type==="pointerdown";
    if(init && event.button===0)canvas.setPointerCapture(event.pointerId);
    if(!canvas.hasPointerCapture(event.pointerId))return;
    const context=canvas.getContext("2d");
    if(!context)return;
    if(event.type==="pointerup"){
      void request(async () => {
        const source=canvas.dataset["editorDrawingSource"];
        if(source){
          const previous=new Image();
          previous.src=source;
          await previous.decode();
          context.save();
          context.globalCompositeOperation="destination-over";
          context.drawImage(previous,0,0,canvas.width,canvas.height);
          context.restore();
        }
        const data=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
        if(data)await attachFile(widget,new File([data],"drawing.png",{type:"image/png"}));
      }).catch(reason=>setError(reason.message));
      return;
    }
    const bounds=canvas.getBoundingClientRect();
    const x=(event.clientX-bounds.x)*canvas.width/bounds.width;
    const y=(event.clientY-bounds.y)*canvas.height/bounds.height;
    const radius=Math.max(1,Math.min(50,Number(block.values["Grosor"]) || 3));
    context.fillStyle=block.values["Color"] || getComputedStyle(canvas).color;
    context.beginPath();
    context.arc(x,y,radius,0,2*Math.PI);
    context.fill();
  }

  function insertComponent(instance: Editor, spec: BlockSpec) {
    const target=instance.selection.getNode();
    const element=target.closest<HTMLElement>("[data-editor-block]");
    const parent=element && records.blockFor(element);
    const field=target.closest<HTMLElement>("[data-editor-field]");
    const region=target.closest<HTMLElement>("[data-editor-region]");
    const slot=field?.dataset["editorKey"] ?? region?.dataset["editorRegion"] ?? "body";
    const values: Record<string,string> = spec.name==="Tabla" ? {Filas:"2",Columnas:"3",Celdas:"{}"} : spec.name==="Acordeón" ? {Elementos:t("Pregunta")} : {};
    const block: EditorBlock={id:crypto.randomUUID(),name:spec.name,values};
    if (parent && element && (field || region)) {
      let depth=0;
      for(let ancestor=element.parentElement?.closest("[data-editor-block]");ancestor;ancestor=ancestor.parentElement?.closest("[data-editor-block]"))depth++;
      const children=parent.slots?.[slot] ?? [];
      if (depth>=maxNestedDepth || children.length>=maxSlotBlocks || !acceptsChild(parent.name,slot,spec.name)) {
        setError(t("No se puede insertar este componente aquí."));
        return;
      }
      replaceWidget(instance,element,{...parent,slots:{...parent.slots,[slot]:[...children,block]}});
    } else insertMarkup(instance,records.widget(block));
    instance.getBody().querySelector<HTMLElement>(`[data-editor-id="${block.id}"] [data-editor-field]`)?.focus({preventScroll:true});
  }

  async function importFile(spec: BlockSpec, values: Record<string, string>, file: File | null) {
    await request(async () => {
      const instance = editor.current;
      if (!instance || !allowed(spec)) return;
      let html: string;
      if (spec.name === "Importar sitio web") {
        html = (await api<{ html: string }>("/api/admin/editor/import/website", {
          method: "POST", space, body: { url: values["URL"], authorized: true },
        })).html;
      } else {
        if (!file || file.size > 2 * 1024 * 1024) throw new Error(t("Selecciona un archivo de hasta 2 MB."));
        if (spec.name === "Importar Markdown") {
          html = (await api<{ html: string }>("/api/admin/editor/markdown/import", {
            method: "POST", space, body: { markdown: await file.text() },
          })).html;
        } else if (spec.name === "Importar HTML") {
          html = (await api<{ html: string }>("/api/admin/editor/source", {
            method: "POST", space, body: { html: await file.text() },
          })).html;
        } else {
          const result = await api<ArchiveImport>("/api/admin/editor/import/archive", {
            method: "POST", space, body: { archive: await fileBase64(file) },
          });
          setArchive(result);
          setArchiveSelection("all");
          return;
        }
      }
      insertMarkup(instance, records.toEditor(readEditorDocument(html)));
      setImporter(null);
    });
  }

  async function insertArchive() {
    const instance = editor.current;
    if (!instance || !archive || !conf?.capabilities.sourceCode || working) return;
    setError("");
    setWorking(true);
    try {
      await request(async () => {
        const pages = archive.pages.filter(page => archiveSelection === "all" || page.id === archiveSelection);
        const urls = new Map<string, string>();
        for (const resource of new Set(pages.flatMap(page => page.resources))) {
          const item = Object.hasOwn(archive.files, resource) ? archive.files[resource] : undefined;
          if (!item) continue;
          const bytes = Uint8Array.from(atob(item.bytes), character => character.charCodeAt(0));
          const saved = await upload("Imagen de bloque", new File([bytes], item.name, { type: item.mime }));
          if (saved["Vista local"]) urls.set(archiveResourcePrefix + encodeURIComponent(resource), saved["Vista local"]);
        }
        const suffix = Array.from(crypto.getRandomValues(new Uint32Array(3)), value => value.toString(36)).join("-");
        const selected = new Map(pages.map(page => ["#" + page.id, `${page.id}-${suffix}`]));
        const html = pages.map(page => {
          const section = document.createElement("section");
          section.id = selected.get("#" + page.id) ?? page.id;
          const heading = document.createElement("h2");
          heading.textContent = page.path;
          const body = document.createElement("template");
          body.innerHTML = DOMPurify.sanitize(page.html);
          for (const image of body.content.querySelectorAll("img[src]")) {
            const src = image.getAttribute("src") ?? "";
            if (!src.startsWith(archiveResourcePrefix)) continue;
            const url = urls.get(src);
            if (url) image.setAttribute("src", url);
            else image.remove();
          }
          for (const link of body.content.querySelectorAll('a[href^="#wiki-b-import-"]')) {
            const target = selected.get(link.getAttribute("href") ?? "");
            if (target) link.setAttribute("href", "#" + target);
            else link.removeAttribute("href");
          }
          section.append(heading, body.content);
          return section.outerHTML;
        }).join("");
        insertMarkup(instance, records.toEditor(readEditorDocument(html)));
        setArchive(null);
        setImporter(null);
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setWorking(false);
    }
  }

  function open(spec: BlockSpec) {
    const instance = editor.current;
    if (!instance || !allowed(spec)) return;
    sync(instance);
    bookmark.current = instance.selection.getBookmark(2, true);
    setError("");
    if (spec.name === "Vista previa") { setPreview(latest.current); return; }
    if (spec.name === "Modo concentración") { setFocus(value => !value); return; }
    const html = renderDocument?.(latest.current) ?? instance.getContent();
    if (spec.name === "Código fuente") { setSource(html); return; }
    if (spec.name === "Exportar Markdown") {
      void api<{ markdown: string }>("/api/admin/editor/markdown/export", { method: "POST", space, body: { html } })
        .then(result => download("txwiki-page.md", result.markdown)).catch(reason => toast.error(reason.message));
      return;
    }
    if (spec.family === "Importación y exportación" || spec.name === "OpenAPI") { setArchive(null); setImporter(spec); return; }
    if (spec.name === "Ayuda") {
      setTool({ name: spec.name, result: t("Usa el menú Insertar o Componentes para añadir contenido.") });
      return;
    }
    if (spec.name === "Revisión de accesibilidad" || spec.name === "Revisión de enlaces") {
      const doc = new DOMParser().parseFromString(DOMPurify.sanitize(html), "text/html");
      if (spec.name === "Revisión de accesibilidad") {
        const missing = doc.querySelectorAll("img:not([alt])").length;
        setTool({ name: spec.name, result: missing ? t("{count} imágenes sin texto alternativo.").replace("{count}", String(missing))
          : t("Todas las imágenes tienen texto alternativo.") });
      } else {
        const links = [...new Set(Array.from(doc.querySelectorAll("a[href]"), link => link.getAttribute("href") ?? ""))]
          .filter(link => /^https?:\/\//i.test(link)).slice(0, 20);
        if (!links.length) { setTool({ name: spec.name, result: t("No hay enlaces externos.") }); return; }
        void api<{ results: { url: string; status: string | number }[] }>("/api/admin/editor/check-links", { method: "POST", space, body: { links } })
          .then(result => setTool({ name: spec.name, result: result.results.map(row => row.url + " · " + row.status).join("\n") }))
          .catch(reason => setError(reason.message));
      }
      return;
    }
    insertComponent(instance,spec);
  }

  function editComponent(event: MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("summary [data-editor-field]")) {
      event.preventDefault();
      return;
    }
    const button = event.target.closest("[data-edit-component], [data-add-faq], [data-add-step], [data-move-step]");
    if (!button || !editor.current) return;
    const widget = button.closest<HTMLElement>("[data-editor-block]");
    const block = widget && records.blockFor(widget);
    const spec = block && blockSpecs.get(block.name);
    if (block && widget && spec && allowed(spec)) {
      event.preventDefault();
      if (button.hasAttribute("data-add-faq") || button.hasAttribute("data-add-step")) {
        const entries=(block.values["Elementos"] ?? block.values["Título"] ?? "").split("\n");
        if(entries.length>=100)return;
        entries.push(t(block.name === "Pasos" ? "Nuevo paso" : "Pregunta"));
        const count=entries.length;
        replaceWidget(editor.current,widget,{...block,values:{...block.values,Elementos:entries.join("\n"),
          Textos:JSON.stringify({...records.itemBodies(block),[count-1]:""})}});
        editor.current.getBody().querySelector<HTMLElement>(`[data-editor-id="${block.id}"] [data-editor-field="Elementos"][data-editor-key="${count-1}"]`)?.focus();
      } else if (button.hasAttribute("data-move-step") && block.name === "Pasos") {
        const entries=(block.values["Elementos"] ?? "").split("\n");
        const index=Number(button.getAttribute("data-move-step"));
        if (!Number.isInteger(index) || index < 1 || index >= entries.length) return;
        const order=entries.map((_, position) => position === index ? index-1 : position === index-1 ? index : position);
        const texts=records.itemBodies(block);
        const slots=Object.fromEntries(order.flatMap((position, destination) => {
          const children=block.slots?.[position];
          return children ? [[String(destination), children]] : [];
        }));
        replaceWidget(editor.current,widget,{...block,slots,values:{...block.values,
          Elementos:order.map(position=>entries[position]).join("\n"),
          Textos:JSON.stringify(Object.fromEntries(order.map((position,destination)=>[destination,texts[position] ?? ""]))) }});
      } else {
        setComponent({block,element:widget,spec:{...spec,fields:spec.fields.filter(field=>!isContentField(field,spec.name))}});
      }
    }
  }

  function moveHotspot(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-editor-hotspot]") : null;
    const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[event.key];
    const instance = editor.current;
    if (!target || !delta || !instance) return;
    const widget = target.closest<HTMLElement>("[data-editor-block]");
    const block = widget && records.blockFor(widget);
    const index = Number(target.dataset["editorHotspot"]);
    if (!widget || block?.name !== "Puntos interactivos" || !Number.isInteger(index) || index < 0 || index >= 30) return;
    const rows = (block.values["Contenido"] ?? "").split("\n");
    const point = rows[index]?.split("|");
    if (!point || point.length < 3) return;
    event.preventDefault();
    event.stopPropagation();
    const adjust = (value: string | undefined, step: number) => String(Math.min(100,Math.max(0,Number(value) + step)));
    point[0] = adjust(point[0],delta[0] ?? 0);
    point[1] = adjust(point[1],delta[1] ?? 0);
    rows[index] = point.join("|");
    replaceWidget(instance,widget,{...block,values:{...block.values,Contenido:rows.join("\n")}});
    instance.getBody().querySelector<HTMLElement>(`[data-editor-id="${block.id}"] [data-editor-hotspot="${index}"]`)?.focus();
  }

  const callbacks = useRef({ allowed, open, sync });
  callbacks.current = { allowed, open, sync };
  useEffect(() => {
    const target = host.current;
    const fixedToolbar = toolbar.current;
    if (!target || !fixedToolbar) return;
    let cancelled = false;
    const unbindDrag = bindClassicBlockDrag(target, () => editor.current, instance => {
      instance.nodeChanged();
      callbacks.current.sync(instance);
    });
    target.innerHTML = DOMPurify.sanitize(records.toEditor(latest.current));
    void loadClassicRuntime().then(async tiny => {
      if (cancelled) return;
      tiny.addI18n("es", tinySpanish);
      const instances = await tiny.init({
        target, inline: true, skin: false, content_css: false, fixed_toolbar_container_target: fixedToolbar,
        toolbar_persist: true, toolbar_mode: "sliding", toolbar: "undo redo | tx_components | blocks | bold italic underline strikethrough | forecolor backcolor | lineheight align | bullist numlist outdent indent | link table",
        menubar: menuBar, mobile: { menubar: menuBar, toolbar_mode: "sliding" }, menu: classicMenus, language: lang,
        plugins: "lists advlist link table charmap emoticons fullscreen searchreplace wordcount",
        font_size_formats: "12px 14px 16px 18px 20px 24px 28px 32px 36px 48px",
        contextmenu: false, branding: false, promotion: false, license_key: "gpl", table_header_type: "sectionCells",
        custom_ui_selector: "[data-editor-hotspot]",
        paste_preprocess: (_instance, event) => { event.content = records.pastedWidgets(event.content); },
        extended_valid_elements: "button[type|class|style|title|aria-label|aria-keyshortcuts|data-editor-hotspot|data-edit-component|data-add-faq|data-add-step|data-move-step],canvas[width|height|class|style|aria-label|data-editor-drawing|data-editor-drawing-source],input[type|accept|data-editor-upload],svg[width|height|viewBox|fill|aria-hidden],circle[cx|cy|r]",
        setup(instance) {
          registerClassicMenus(instance, t, spec => callbacks.current.allowed(spec), spec => callbacks.current.open(spec));
          instance.on("focusin", event => {
            if (event.target instanceof Element && event.target.closest("[data-editor-hotspot]")) event.stopImmediatePropagation();
          }, true);
          function insertFieldBreak(event: KeyboardEvent | InputEvent) {
            if (event.defaultPrevented || event.isComposing || !event.cancelable) return;
            const field = instance.selection.getNode().closest('[data-editor-multiline="true"]');
            if (!field?.contains(instance.selection.getRng().endContainer)) return;
            event.preventDefault();
            const range = instance.selection.getRng();
            instance.undoManager.transact(() => {
              range.deleteContents();
              const line = instance.getDoc().createElement("br");
              range.insertNode(line);
              const remaining = instance.getDoc().createRange();
              remaining.selectNodeContents(field);
              remaining.setStartAfter(line);
              if (!remaining.toString() && !remaining.cloneContents().querySelector("br")) line.after(line.cloneNode());
              range.setStartAfter(line);
              range.collapse(true);
              instance.selection.setRng(range);
            });
            callbacks.current.sync(instance);
          }
          instance.on("keydown", event => {
            if (event.key === "Enter" && !event.altKey && !event.ctrlKey && !event.metaKey) insertFieldBreak(event);
          }, true);
          instance.on("beforeinput", event => {
            if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") insertFieldBreak(event);
          }, true);
          instance.on("init", () => {
            if (cancelled) return;
            editor.current = instance;
            lastHtml.current = instance.getContent();
            setReady(true);
          });
          instance.on("input change undo redo cut paste ExecCommand", () => {
            if (!cancelled && editor.current === instance) callbacks.current.sync(instance);
          });
          instance.on("blur", () => {
            if (!cancelled && editor.current === instance) {
              records.removeDuplicates(instance.getBody());
              callbacks.current.sync(instance);
            }
          });
          instance.on("ObjectSelected", event => {
            if(event.targetClone instanceof Element)event.targetClone.setAttribute("aria-hidden","true");
          });
          instance.on("mousedown", event => {
            if (event.target instanceof Element && event.target.closest("[data-edit-component], [data-add-faq], [data-add-step], [data-move-step]")) event.preventDefault();
          });
        },
      });
      if (cancelled) instances.forEach(instance => instance.remove());
    }).catch(() => { if (!cancelled) setError(t("No se pudo cargar el contenido")); });
    return () => {
      cancelled = true;
      unbindDrag();
      editor.current?.remove();
      editor.current = null;
      setReady(false);
    };
  }, [lang]);

  return <div className={focus ? "admin-editor admin-editor-concentration" : "admin-editor"}>
    <div ref={toolbar} className="admin-classic-toolbar" aria-label={t("Contenido de la página")}/>
    {!ready && !error && <div className="tx-skel h-40 m-4" role="status" aria-label={t("Cargando")}/>}
    <div ref={host} id={id} hidden={!ready} data-tinymce-mount="txwiki-admin-editor" className="tx-prose admin-classic-content"
      aria-label={t("Contenido de la página")} onClick={editComponent} onKeyDownCapture={moveHotspot}
      onFocusCapture={event => { if (event.target.closest("[data-editor-hotspot]")) event.stopPropagation(); }}
      onPointerDown={drawInline} onPointerMove={drawInline} onPointerUp={drawInline}
      onInput={inlineInput}/>
    {error && <Notice error>{error}</Notice>}
    {importer?.name === "OpenAPI" && <OpenApiImport space={space} onCancel={() => setImporter(null)} onImport={html => {
      const instance = editor.current;
      if (instance) insertMarkup(instance, records.toEditor(readEditorDocument(html)));
      setImporter(null);
    }}/>}
    {importer && importer.name !== "OpenAPI" && <section className="admin-editor-task" aria-label={t(importer.name)}>
      <h3>{t(importer.name)}</h3>
      {importer.name === "Importar Markdown" && <p className="admin-muted">{t("Selecciona un archivo .md.")}</p>}
      {archive ? <>
        <label className="admin-field"><span>{t("Páginas del archivo")}</span>
          <select className="admin-input" value={archiveSelection} disabled={working}
            onChange={event => setArchiveSelection(event.target.value)}>
            <option value="all">{t("Todas las páginas")}</option>
            {archive.pages.map(page => <option key={page.id} value={page.id}>{page.title} ({page.path})</option>)}
          </select>
        </label>
        <div className="mt-3 max-h-72 space-y-3 overflow-auto" aria-label={t("Vista previa")}>
          {archive.pages.filter(page => archiveSelection === "all" || page.id === archiveSelection).map(page =>
            <details key={page.id}><summary>{page.path}</summary><Prose><ArticleContent html={page.html}/></Prose></details>)}
        </div>
        <div className="admin-actions">
          <Button type="button" variant="outline" disabled={working}
            onClick={() => { setArchive(null); setImporter(null); }}>{t("Cancelar")}</Button>
          <Button type="button" disabled={working} onClick={() => void insertArchive()}>{t("Importar")}</Button>
        </div>
      </> : <BlockFields key={importer.name} spec={importer}
        submitLabel={importer.name === "Importar ZIP" ? "Continuar" : "Importar"} onCancel={() => setImporter(null)}
        onSubmit={(values, file) => importFile(importer, values, file)}/>}
    </section>}
    {component && <Dialog open onOpenChange={open => { if (!open && !pending.current) setComponent(null); }}>
      <DialogContent className="admin-modal max-w-2xl max-h-[90dvh] overflow-auto">
        <DialogTitle>{t(component.spec.name)}</DialogTitle>
        <DialogDescription>{t("Configuración del componente")}</DialogDescription>
        {component.spec.fields.length>0 && <BlockFields key={component.block.id} spec={component.spec} initial={component.block.values}
          submitLabel="Guardar" onSubmit={saveComponent} onCancel={() => setComponent(null)}/>}
        <Button variant="ghost" className="text-destructive"
          onClick={() => { setRemove(component); setComponent(null); }}>{t("Eliminar")}</Button>
      </DialogContent>
    </Dialog>}
    <ConfirmDialog open={Boolean(remove)} title="¿Eliminar este bloque?" description="Se eliminará el componente y su contenido." confirm="Eliminar" destructive
      onCancel={() => setRemove(null)} onConfirm={() => {
        const instance = editor.current;
        const node = remove?.element;
        if (instance && node?.isConnected) {
          instance.undoManager.transact(() => node.remove());
          onContentChange(instance);
        }
        setRemove(null);
      }}/>
    {preview && <Dialog open onOpenChange={open => { if (!open) setPreview(null); }}>
      <DialogContent ref={previewDialog} className="admin-modal admin-editor-preview-dialog" onEscapeKeyDown={event => {
        const glossary = previewDialog.current?.querySelector<HTMLButtonElement>('[data-wiki-glossary-trigger][aria-expanded="true"]');
        if (!glossary) return;
        event.preventDefault();
        glossary.click();
      }}>
        <DialogTitle>{t("Vista previa")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Contenido de la página")}</DialogDescription>
        <Prose className="wiki-editor-preview space-y-5">
          {preview.map(block => isRichText(block) ? <ArticleContent key={block.id} html={block.values["HTML"] ?? ""}/>
            : <PublishedBlock key={block.id} block={block}/>)}
        </Prose>
      </DialogContent>
    </Dialog>}
    {source !== null && <Dialog open onOpenChange={open => { if (!open && !working) setSource(null); }}>
      <DialogContent className="admin-modal max-w-4xl max-h-[90dvh] overflow-auto">
        <DialogTitle>{t("Código fuente")}</DialogTitle>
        <DialogDescription className="sr-only">{t("Contenido de la página")}</DialogDescription>
        <textarea className="admin-input font-mono min-h-72" aria-label={t("Código fuente")} value={source} onChange={event => setSource(event.target.value)}/>
        <Button disabled={working} onClick={() => {
          const instance = editor.current;
          if (!instance || !conf?.capabilities?.sourceCode) return;
          setWorking(true);
          void request(() => api<{ html: string }>("/api/admin/editor/source", { method: "POST", space, body: { html: source } }))
            .then(result => {
              instance.undoManager.transact(() => instance.setContent(records.toEditor(readEditorDocument(result.html))));
              onContentChange(instance);
              setSource(null);
            }).catch(reason => toast.error(reason.message)).finally(() => setWorking(false));
        }}>{t("Aplicar")}</Button>
      </DialogContent>
    </Dialog>}
    {tool && <Dialog open onOpenChange={open => { if (!open) setTool(null); }}>
      <DialogContent className="admin-modal"><DialogTitle>{t(tool.name)}</DialogTitle>
        <DialogDescription className="whitespace-pre-wrap">{tool.result}</DialogDescription></DialogContent>
    </Dialog>}
  </div>;
}
