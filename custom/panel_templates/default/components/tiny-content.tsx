import { useEffect, useId, useRef, useState } from "react";
import type { Editor } from "tinymce";
import DOMPurify from "dompurify";
import { useAdmin } from "@/lib/admin/prefs";
import { Notice } from "./ui";

let runtime: Promise<typeof import("tinymce").default> | undefined;

export function loadEditor() {
  runtime ??= import("tinymce").then(async ({ default: tiny }) => {
    await Promise.all([import("tinymce/icons/default"), import("tinymce/themes/silver"), import("tinymce/models/dom"), import("tinymce/plugins/lists")]);
    return tiny;
  }).catch(error => { runtime = undefined; throw error; });
  return runtime;
}

export function TinyContent({value,onChange,label}: {
  value:string;onChange:(html:string)=>void;label?:string;
}) {
  const { t } = useAdmin();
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
    if (!target) return;
    target.innerHTML = DOMPurify.sanitize(callbacks.current.value);
    void loadEditor().then(async tiny => {
      if (cancelled) return;
      const editors = await tiny.init({
        target, inline: true, skin: false, content_css: false, menubar: false, toolbar: false, plugins: "lists",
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
  }, []);
  useEffect(()=>{
    if(!editor.current||currentHtml.current===value)return;
    currentHtml.current=value;
    editor.current.setContent(DOMPurify.sanitize(value));
  },[value,ready]);
  return <>
    {failed ? <Notice error>{t("No se pudo cargar el contenido")}</Notice> : null}
    <div id={id} ref={host} data-tinymce-mount="txwiki-admin-editor" className="tx-prose admin-rich-content outline-none" hidden={!ready}
      aria-label={label ?? t("Contenido de la página")} />
  </>;
}
