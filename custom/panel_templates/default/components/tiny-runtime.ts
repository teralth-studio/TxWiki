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
