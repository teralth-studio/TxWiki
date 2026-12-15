import DOMPurify from "dompurify";
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type PointerEvent } from "react";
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
import { isContentField } from "./classic-editor-fields";
import { blockSpecs, classicMenus, registerClassicMenus, tinySpanish } from "./classic-editor-menu";
import { isRichText, readEditorDocument } from "./editor-document";
import { loadEditor } from "./tiny-content";
import { Button, ConfirmDialog, Notice, download } from "./ui";
import "tinymce/skins/ui/oxide/skin.min.css";

const menuBar = "file edit view insert format tools table help";

async function loadClassicRuntime() {
  const tiny = await loadEditor();
  await Promise.all([
    import("tinymce/plugins/advlist"), import("tinymce/plugins/charmap"), import("tinymce/plugins/fullscreen"),
    import("tinymce/plugins/link"), import("tinymce/plugins/searchreplace"), import("tinymce/plugins/table"),
    import("tinymce/plugins/wordcount"),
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
    if (spec.name.startsWith("Nota interna")) return Boolean(conf?.capabilities.internalNotes);
    if (spec.name === "Importar sitio web") return Boolean(conf?.capabilities.sourceCode && conf.websiteImportConfigured);
    if (["Código fuente", "Importar HTML", "Importar ZIP"].includes(spec.name)) return Boolean(conf?.capabilities.sourceCode);
    if (spec.family === "Integraciones e incrustaciones") return Boolean(conf?.capabilities.iframe);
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
    void request(async () => {
      const patch=await upload(block.name,file);
      const current=records.blockFor(element);
      if (current && element.isConnected) replaceWidget(instance,element,{...current,values:{...current.values,...patch}});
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
      const save=()=>canvas.toBlob(data=>{if(data)attachFile(widget,new File([data],"drawing.png",{type:"image/png"}));});
      const source=canvas.dataset["editorDrawingSource"];
      if(!source){save();return;}
      const previous=new Image();
      previous.onload=()=>{
        context.save();
        context.globalCompositeOperation="destination-over";
        context.drawImage(previous,0,0,canvas.width,canvas.height);
        context.restore();
        delete canvas.dataset["editorDrawingSource"];
        canvas.style.backgroundImage="";
        save();
      };
      previous.onerror=save;
      previous.src=source;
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
          const result = await api<{ pages: { html: string }[] }>("/api/admin/editor/import/archive", {
            method: "POST", space, body: { archive: await fileBase64(file) },
          });
          html = result.pages.map(page => page.html).join("<hr>");
        }
      }
      insertMarkup(instance, records.toEditor(readEditorDocument(html)));
      setImporter(null);
    });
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
    if (spec.family === "Importación y exportación") { setImporter(spec); return; }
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
    const button = event.target.closest("[data-edit-component], [data-add-faq]");
    if (!button || !editor.current) return;
    const widget = button.closest<HTMLElement>("[data-editor-block]");
    const block = widget && records.blockFor(widget);
    const spec = block && blockSpecs.get(block.name);
    if (block && widget && spec && allowed(spec)) {
      event.preventDefault();
      if (button.hasAttribute("data-add-faq")) {
        const questions=(block.values["Elementos"] ?? block.values["Título"] ?? "").split("\n");
        if(questions.length>=100)return;
        questions.push(t("Pregunta"));
        const count=questions.length;
        replaceWidget(editor.current,widget,{...block,values:{...block.values,Elementos:questions.join("\n"),
          Textos:JSON.stringify({...records.itemBodies(block),[count-1]:""})}});
        editor.current.getBody().querySelector<HTMLElement>(`[data-editor-id="${block.id}"] [data-editor-field="Elementos"][data-editor-key="${count-1}"]`)?.focus();
      } else {
        setComponent({block,element:widget,spec:{...spec,fields:spec.fields.filter(field=>!isContentField(field,spec.name))}});
      }
    }
  }

  const callbacks = useRef({ allowed, open, sync });
  callbacks.current = { allowed, open, sync };
  useEffect(() => {
    const target = host.current;
    const fixedToolbar = toolbar.current;
    if (!target || !fixedToolbar) return;
    let cancelled = false;
    target.innerHTML = DOMPurify.sanitize(records.toEditor(latest.current));
    void loadClassicRuntime().then(async tiny => {
      if (cancelled) return;
      tiny.addI18n("es", tinySpanish);
      const instances = await tiny.init({
        target, inline: true, skin: false, content_css: false, fixed_toolbar_container_target: fixedToolbar,
        toolbar_persist: true, toolbar_mode: "sliding", toolbar: "undo redo | tx_components | blocks | bold italic underline strikethrough | forecolor backcolor | lineheight align | bullist numlist outdent indent | link table",
        menubar: menuBar, mobile: { menubar: menuBar, toolbar_mode: "sliding" }, menu: classicMenus, language: lang,
        plugins: "lists advlist link table charmap fullscreen searchreplace wordcount",
        font_size_formats: "12px 14px 16px 18px 20px 24px 28px 32px 36px 48px",
        contextmenu: false, branding: false, promotion: false, license_key: "gpl",
        paste_preprocess: (_instance, event) => { event.content = records.pastedWidgets(event.content); },
        extended_valid_elements: "button[type|class|title|aria-label|data-edit-component|data-add-faq],canvas[width|height|class|style|aria-label|data-editor-drawing|data-editor-drawing-source],input[type|accept|data-editor-upload],svg[width|height|viewBox|fill|aria-hidden],circle[cx|cy|r]",
        setup(instance) {
          registerClassicMenus(instance, t, spec => callbacks.current.allowed(spec), spec => callbacks.current.open(spec));
          function insertFieldBreak(event: KeyboardEvent | InputEvent) {
            if (event.defaultPrevented || event.isComposing || !event.cancelable) return;
            const field = instance.selection.getNode().closest('[data-editor-multiline="true"]');
            if (!field?.contains(instance.selection.getRng().endContainer)) return;
            event.preventDefault();
            instance.execCommand("InsertLineBreak");
          }
          instance.on("keydown", event => {
            if (event.key === "Enter" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) insertFieldBreak(event);
          }, true);
          instance.on("beforeinput", event => {
            if (event.inputType === "insertParagraph") insertFieldBreak(event);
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
            if (event.target instanceof Element && event.target.closest("[data-edit-component], [data-add-faq]")) event.preventDefault();
          });
        },
      });
      if (cancelled) instances.forEach(instance => instance.remove());
    }).catch(() => { if (!cancelled) setError(t("No se pudo cargar el contenido")); });
    return () => {
      cancelled = true;
      editor.current?.remove();
      editor.current = null;
      setReady(false);
    };
  }, [lang]);

  return <div className={focus ? "admin-editor admin-editor-concentration" : "admin-editor"}>
    <div ref={toolbar} className="admin-classic-toolbar" aria-label={t("Contenido de la página")}/>
    {!ready && !error && <div className="tx-skel h-40 m-4" role="status" aria-label={t("Cargando")}/>}
    <div ref={host} id={id} hidden={!ready} data-tinymce-mount="txwiki-admin-editor" className="tx-prose admin-classic-content"
      aria-label={t("Contenido de la página")} onClick={editComponent}
      onPointerDown={drawInline} onPointerMove={drawInline} onPointerUp={drawInline}
      onInput={inlineInput}/>
    {error && <Notice error>{error}</Notice>}
    {importer && <section className="admin-editor-task" aria-label={t(importer.name)}>
      <h3>{t(importer.name)}</h3>
      {importer.name === "Importar Markdown" && <p className="admin-muted">{t("Selecciona un archivo .md.")}</p>}
      <BlockFields key={importer.name} spec={importer} submitLabel="Importar" onCancel={() => setImporter(null)}
        onSubmit={(values, file) => importFile(importer, values, file)}/>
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
      <DialogContent className="admin-modal max-w-5xl max-h-[90dvh] overflow-auto">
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
          if (!instance || !conf?.capabilities.sourceCode) return;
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
