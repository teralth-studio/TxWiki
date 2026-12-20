import { useEffect, useId, useRef, useState } from "react";
import type { Editor } from "tinymce";
import DOMPurify from "dompurify";
import { useAdmin } from "@/lib/admin/prefs";
import { Notice } from "./ui";
import "tinymce/skins/ui/oxide/skin.min.css";

const tinySpanish = {
  File: "Archivo", Edit: "Editar", View: "Ver", Insert: "Insertar", Format: "Formato",
  Tools: "Herramientas", Table: "Tabla", Help: "Ayuda", Undo: "Deshacer", Redo: "Rehacer",
  Bold: "Negrita", Italic: "Cursiva", Underline: "Subrayado", Strikethrough: "Tachado",
  Blocks: "Bloques", Paragraph: "Párrafo", "More...": "Más opciones", "Line height": "Interlineado",
  "Text color": "Color de texto", "Background color": "Color de resaltado", "Bullet list": "Lista con viñetas",
  "Numbered list": "Lista numerada", Fullscreen: "Pantalla completa", "Find and replace": "Buscar y reemplazar",
  "Align left": "Alinear a la izquierda", "Align center": "Centrar", "Align right": "Alinear a la derecha",
  Emojis: "Emojis", "Special Character": "Carácter especial",
};

let runtime: Promise<typeof import("tinymce").default> | undefined;

export function loadEditor() {
  runtime ??= import("tinymce").then(async ({ default: tiny }) => {
    await Promise.all([
      import("tinymce/icons/default"), import("tinymce/themes/silver"), import("tinymce/models/dom"),
      import("tinymce/plugins/lists"), import("tinymce/plugins/link"), import("tinymce/plugins/table"),
    ]);
    tiny.addI18n("es", tinySpanish);
    return tiny;
  }).catch(error => { runtime = undefined; throw error; });
  return runtime;
}

export function TinyContent({value,onChange,label}: {
  value:string;onChange:(html:string)=>void;label?:string;
}) {
  const { t, lang } = useAdmin();
  const toolbar = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const id=useId();
  const callbacks = useRef({ value, onChange });
  callbacks.current = { value, onChange };
  const currentHtml=useRef(value);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const target = host.current;
    const fixedToolbar = toolbar.current;
    if (!target || !fixedToolbar) return;
    setReady(false);
    setFailed(false);
    target.innerHTML = DOMPurify.sanitize(callbacks.current.value);
    void loadEditor().then(async tiny => {
      if (cancelled) return;
      const editors = await tiny.init({
        target, inline: true, skin: false, content_css: false, language: lang,
        fixed_toolbar_container_target: fixedToolbar, toolbar_persist: true, toolbar_mode: "sliding",
        menubar: false, mobile: { menubar: false, toolbar_mode: "sliding" },
        toolbar: "undo redo | blocks | bold italic underline strikethrough | forecolor backcolor | bullist numlist | align | link table",
        plugins: "lists link table", contextmenu: false,
        branding: false, license_key: "gpl", promotion: false,
        setup(instance) {
          instance.on("init", () => { if (!cancelled) { editor.current = instance; setReady(true); } });
          instance.on("input change undo redo", () => {
            const html=instance.getContent();
            if(currentHtml.current!==html){currentHtml.current=html;callbacks.current.onChange(html);}
          });
        },
      });
      if (cancelled) editors.forEach(instance => instance.remove());
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; editor.current?.remove(); editor.current = null; };
  }, [lang]);
  useEffect(()=>{
    if(!editor.current||currentHtml.current===value)return;
    currentHtml.current=value;
    editor.current.setContent(DOMPurify.sanitize(value));
  },[value,ready]);
  return <div className="admin-editor">
    <div ref={toolbar} className="admin-classic-toolbar" aria-label={label ?? t("Contenido de la página")}/>
    {failed && <Notice error>{t("No se pudo cargar el contenido")}</Notice>}
    {!ready && !failed && <div className="tx-skel h-40 m-4" role="status" aria-label={t("Cargando")}/>}
    <div id={id} ref={host} data-tinymce-mount="txwiki-admin-editor" className="tx-prose admin-classic-content" hidden={!ready}
      aria-label={label ?? t("Contenido de la página")} />
  </div>;
}
