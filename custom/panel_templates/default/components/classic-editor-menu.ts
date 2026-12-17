import type { Editor } from "tinymce";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { BLOCK_SPECS, type BlockSpec } from "@/data/admin/blocks";
import { blockIcon } from "./block-icons";

const utilities = new Set(["Formato y herramientas", "Importación y exportación"]);
export const blockSpecs = new Map(BLOCK_SPECS.map(spec => [spec.name, spec]));

const native: Record<string, [string, string?]> = {
  "Párrafo": ["FormatBlock", "p"],
  "Cita": ["FormatBlock", "blockquote"],
  "Lista con viñetas": ["InsertUnorderedList"],
  "Lista numerada": ["InsertOrderedList"],
  "Divisor": ["InsertHorizontalRule"],
};
for (const level of [1, 2, 3, 4, 5, 6]) native["Título H" + level] = ["FormatBlock", "h" + level];

export const classicMenus = {
  file: { title: "File", items: "tx_import tx_export | tx_preview" },
  edit: { title: "Edit", items: "undo redo | cut copy paste pastetext | selectall searchreplace" },
  view: { title: "View", items: "tx_preview fullscreen tx_focus tx_source" },
  insert: { title: "Insert", items: "link charmap emoticons tx_heading_anchor | tx_components" },
  format: { title: "Format", items: "bold italic underline strikethrough superscript subscript codeformat | blocks fontfamily fontsize align lineheight | forecolor backcolor removeformat" },
  tools: { title: "Tools", items: "wordcount | tx_accessibility tx_links" },
  table: { title: "Table", items: "inserttable | cell row column | advtablesort | tableprops deletetable" },
  help: { title: "Help", items: "tx_help" },
};

export const tinySpanish = {
  File: "Archivo", Edit: "Editar", View: "Ver", Insert: "Insertar", Format: "Formato",
  Tools: "Herramientas", Table: "Tabla", Help: "Ayuda", Undo: "Deshacer", Redo: "Rehacer",
  Bold: "Negrita", Italic: "Cursiva", Underline: "Subrayado", Strikethrough: "Tachado",
  Blocks: "Bloques", Paragraph: "Párrafo", "More...": "Más opciones", "Line height": "Interlineado",
  "Text color": "Color de texto", "Background color": "Color de resaltado", "Bullet list": "Lista con viñetas",
  "Numbered list": "Lista numerada", Fullscreen: "Pantalla completa", "Find and replace": "Buscar y reemplazar",
  "Align left": "Alinear a la izquierda", "Align center": "Centrar", "Align right": "Alinear a la derecha",
  Emojis: "Emojis", "Special Character": "Carácter especial",
};

export function registerClassicMenus(editor: Editor, translate: (key: string) => string,
  allowed: (spec: BlockSpec) => boolean, open: (spec: BlockSpec) => void) {
  const registry = editor.ui.registry;
  registry.addMenuItem("tx_heading_anchor", {
    text: translate("Editar ancla del encabezado"),
    onSetup(api) {
      const update = () => api.setEnabled(Boolean(editor.selection.getNode().closest("h1,h2,h3,h4,h5,h6")));
      editor.on("NodeChange", update);
      update();
      return () => { editor.off("NodeChange", update); };
    },
    onAction() {
      const heading = editor.selection.getNode().closest<HTMLElement>("h1,h2,h3,h4,h5,h6");
      if (!heading) return;
      editor.windowManager.open({
        title: translate("Editar ancla del encabezado"),
        initialData: { anchor: heading.id.replace(/^wiki-h-/, "") },
        body: { type: "panel", items: [{ type: "input", name: "anchor", label: translate("Ancla") }] },
        buttons: [
          { type: "cancel", text: translate("Cancelar") },
          { type: "submit", text: translate("Guardar"), primary: true },
        ],
        onSubmit(dialog) {
          const value = dialog.getData().anchor.trim().toLowerCase();
          const id = "wiki-h-" + value;
          const used = Array.from(editor.getBody().querySelectorAll("[id]")).some(node => node !== heading && node.id === id);
          if (!/^[\p{L}\p{N}][\p{L}\p{N}-]{0,159}$/u.test(value) || used) {
            editor.notificationManager.open({ type: "error", text: translate("Ingresa un ancla válida y única.") });
            return;
          }
          editor.undoManager.transact(() => {
            if (heading.id && heading.id !== id && /^wiki-h-[\p{L}\p{N}-]{1,160}$/u.test(heading.id)) {
              const aliases = new Set((heading.dataset["anchorAliases"] ?? "").split(" ").filter(Boolean));
              aliases.add(heading.id);
              aliases.delete(id);
              heading.dataset["anchorAliases"] = [...aliases].slice(-8).join(" ");
            }
            heading.id = id;
            heading.dataset["headingAnchor"] = "true";
          });
          editor.dispatch("change");
          dialog.close();
        },
      });
    },
  });
  const components = BLOCK_SPECS.filter(spec => !utilities.has(spec.family) && !spec.name.startsWith("Callout "));
  const families = [...new Set(components.map(spec => spec.family))];
  const icons=new Map<string,string>();
  for (const [index, spec] of BLOCK_SPECS.entries()) {
    const icon="tx-block-"+index;
    registry.addIcon(icon,renderToStaticMarkup(createElement(blockIcon(spec.name),{size:16,"aria-hidden":true})));
    icons.set(spec.name,icon);
  }
  function item(spec: BlockSpec) {
    return {
      type: "menuitem" as const,
      text: translate(spec.name),
      ...(icons.get(spec.name) ? {icon:icons.get(spec.name)!} : {}),
      onAction: () => {
        const command = native[spec.name];
        if (command && !editor.selection.getNode().closest("[data-editor-field]")) editor.execCommand(command[0], false, command[1]);
        else if (allowed(spec)) open(spec);
      },
    };
  }
  function sections() {
    return families.flatMap(family => {
      const members = components.filter(spec => spec.family === family && allowed(spec));
      return members.length ? [{
        type: "nestedmenuitem" as const, text: translate(family), getSubmenuItems: () => members.map(item),
      }] : [];
    });
  }
  registry.addNestedMenuItem("tx_components", { text: translate("Componentes"), getSubmenuItems: sections });
  registry.addMenuButton("tx_components", { text: translate("Componentes"), fetch: callback => callback(sections()) });
  registry.addNestedMenuItem("tx_import", {
    text: translate("Importar"), getSubmenuItems: () => BLOCK_SPECS.filter(spec =>
      spec.family === "Importación y exportación" && spec.name.startsWith("Importar") && allowed(spec)).map(item),
  });
  const actions = {
    tx_export: "Exportar Markdown", tx_preview: "Vista previa", tx_source: "Código fuente", tx_focus: "Modo concentración",
    tx_accessibility: "Revisión de accesibilidad", tx_links: "Revisión de enlaces", tx_help: "Ayuda",
  };
  for (const [key, name] of Object.entries(actions)) {
    const spec = blockSpecs.get(name);
    if (!spec) continue;
    registry.addMenuItem(key, {
      text: translate(name),
      onSetup: control => { control.setEnabled(allowed(spec)); return () => {}; },
      onAction: () => { if (allowed(spec)) open(spec); },
    });
  }
}
