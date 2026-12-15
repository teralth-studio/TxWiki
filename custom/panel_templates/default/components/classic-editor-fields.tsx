import { renderToStaticMarkup } from "react-dom/server.browser";
import { Fragment } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { EditorBlock } from "@/data/admin/blocks";
import { EditorBlockView, type RenderSlot } from "@/components/blocks/editor-blocks";
import { Prose } from "@/components/blocks/basic";
import { listHtml } from "@/components/blocks/list-block";
import { EditorialTranslations } from "@/lib/prefs";

const contentFields = new Set([
  "Título", "Contenido", "Contenido alternativo", "Descripción", "Elementos", "Textos",
  "Celdas", "Pie de imagen", "Texto alternativo", "Expresión TeX", "Fuente Mermaid", "Fuente OpenAPI", "Texto de lista",
]);

export function isContentField(field: string, block: string) {
  if (field === "Archivo" && !block.startsWith("Importar")) return true;
  return contentFields.has(field) && !(field === "Contenido" && block === "Cuenta atrás");
}

export function renderEditorSlot(slot: string) {
  return <div className="admin-component-region" data-editor-region={slot}/>;
}

export function renderEditableBlock(block: EditorBlock, t: (name: string) => string, cache: QueryClient, renderSlot: RenderSlot) {
  const used = new Set<string>();
  function edit(field: string, value: string, multiline = false, label?: string, _serialize?: unknown, storage = field, key?: string) {
    used.add(field);
    used.add(storage);
    const caption = label ?? t(field);
    return <span contentEditable tabIndex={0} role="textbox" aria-label={caption} aria-multiline={multiline}
      className="admin-component-value" data-placeholder={caption} data-editor-field={storage}
      data-editor-key={key} data-editor-original={value} data-editor-multiline={multiline ? "true" : undefined}>
      {multiline ? value.split("\n").map((line,index)=><Fragment key={index}>{index > 0 && <br/>}{line}</Fragment>) : value}
    </span>;
  }
  const tasks=block.name==="Lista de tareas";
  if(tasks)used.add("Contenido");
  const view=renderToStaticMarkup(<QueryClientProvider client={cache}><EditorialTranslations value={t}><Prose>
    {tasks ? <>
      <div className="admin-component-value admin-component-tasks" aria-label={t("Contenido")} role="textbox" aria-multiline="true"
        contentEditable tabIndex={0} data-editor-field="Texto de lista"
        dangerouslySetInnerHTML={{__html:listHtml("tasks",block.values)}}/>
      {renderSlot("body")}
    </> :
    <EditorBlockView blockId={block.id} name={block.name} values={block.values} slots={block.slots}
      translate={t} edit={edit} renderSlot={renderSlot}/>}
  </Prose></EditorialTranslations></QueryClientProvider>);
  return {
    view,
    source: (fields: string[]) => renderToStaticMarkup(<>
      {fields.filter(field => isContentField(field, block.name) && !used.has(field) &&
        !["Celdas", "Textos", "Texto de lista", "Archivo"].includes(field)).map(field =>
        <div className="admin-component-source" key={field}>
          <span className="admin-muted">{t(field)}</span>
          {edit(field, block.values[field] ?? "", field.startsWith("Contenido") || field.startsWith("Fuente") || field === "Elementos")}
        </div>)}
    </>),
  };
}
