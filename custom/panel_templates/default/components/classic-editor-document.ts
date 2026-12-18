import DOMPurify from "dompurify";
import type { QueryClient } from "@tanstack/react-query";
import { BLOCK_SPECS, type EditorBlock } from "@/data/admin/blocks";
import { duplicateBlock, validSlot } from "@/data/admin/nested-blocks";
import { listHtml, sanitizeList } from "@/components/blocks/list-block";
import { isContentField, renderEditableBlock, renderEditorSlot } from "./classic-editor-fields";
import { isRichText, readEditorDocument, richText } from "./editor-document";

const tokenAttribute = "data-tx-editor-token";
const selector = `[${tokenAttribute}]`;
const fields = new Map(BLOCK_SPECS.map(spec => [spec.name, spec.fields]));
const controls = ["a[href]", "button", "input", "iframe"];

function owned<T extends Element>(element: Element, query: string) {
  return [...element.querySelectorAll<T>(query)].filter(node => node.closest(selector) === element);
}

function text(node: Node): string {
  if (node instanceof HTMLBRElement) return "\n";
  if (!(node instanceof Element)) return node.textContent ?? "";
  return [...node.childNodes].map(child => {
    const value = text(child);
    return child instanceof Element && child.matches("div,p") && child.previousSibling ? "\n" + value : value;
  }).join("");
}

function mappedText(value: string | undefined): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(value ?? "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.fromEntries(Object.entries(parsed).filter(([key, text]) => /^(?:\d{1,2}|(?:h|\d{1,2}):[0-7])$/.test(key) && typeof text === "string"));
    }
  } catch {}
  return {};
}

function nativeMarkup(block: EditorBlock) {
  if (isRichText(block)) return block.values["HTML"] ?? "";
  if (Object.keys(block.slots ?? {}).length) return null;
  if (block.name === "Lista con viñetas") return listHtml("bullets", block.values);
  if (block.name === "Lista numerada") return listHtml("numbers", block.values);
  if (block.name === "Divisor") return "<hr>";
  const heading = /^Título H([1-6])$/.exec(block.name);
  const tag = heading?.[1] ? "h" + heading[1] : block.name === "Párrafo" ? "p" : block.name === "Cita" ? "blockquote" : "";
  if (!tag) return null;
  const element = document.createElement(tag);
  element.textContent = block.values["Título"] || block.values["Contenido"] || "";
  return element.outerHTML;
}

export function classicDocument(translate: (key: string) => string, cache: QueryClient) {
  const records = new Map<string, EditorBlock>();

  function widget(block: EditorBlock) {
    const token = crypto.randomUUID();
    records.set(token, block);
    const element = document.createElement("div");
    element.className = "admin-editor-widget";
    element.setAttribute("contenteditable", "false");
    element.setAttribute(tokenAttribute, token);
    element.dataset["editorBlock"] = block.name;
    element.dataset["editorId"] = block.id;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "admin-editor-widget-action";
    button.dataset["editComponent"] = "";
    button.setAttribute("aria-label", translate("Editar componente") + ": " + translate(block.name));
    button.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    button.title = translate("Arrastra para reordenar. Pulsa para editar la configuración.");
    button.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>';
    const preview = document.createElement("div");
    preview.className = "admin-editor-widget-preview";
    const rendered = renderEditableBlock(block, translate, cache, (slot) =>
      validSlot(block.name,slot) ? renderEditorSlot(slot) : null);
    preview.innerHTML = DOMPurify.sanitize(rendered.view + rendered.source(fields.get(block.name) ?? []),
      { FORBID_TAGS: ["iframe", "form", "input"], ADD_ATTR: ["contenteditable"] });
    for (const node of preview.querySelectorAll(controls.join(","))) {
      if (node.tagName === "A") node.removeAttribute("href");
      else if (!node.hasAttribute("data-editor-hotspot")) node.remove();
    }
    preview.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
    for (const region of preview.querySelectorAll<HTMLElement>("[data-editor-region]")) {
      const slot=region.dataset["editorRegion"] ?? "";
      const children=block.slots?.[slot] ?? [];
      region.innerHTML=children.map(widget).join("");
    }
    if (fields.get(block.name)?.includes("Archivo")) {
      const input=document.createElement("input");
      const label=document.createElement("label");
      label.className="admin-component-source";
      label.textContent=translate("Archivo");
      input.type="file";
      if (block.name!=="Adjunto") input.accept="image/*";
      input.dataset["editorUpload"]="";
      label.append(input);
      preview.append(label);
    }
    if (block.name === "Dibujo") {
      const canvas=document.createElement("canvas");
      canvas.className="admin-drawing-surface";
      canvas.width=640;
      canvas.height=220;
      canvas.dataset["editorDrawing"]="";
      canvas.setAttribute("aria-label",translate("Dibujo a mano alzada"));
      const source=block.values["Vista local"] ?? "";
      if (/^\/media\/[a-z0-9_-]+\.(png|jpe?g|gif|webp)$/i.test(source)) {
        canvas.dataset["editorDrawingSource"]=source;
        canvas.style.backgroundImage=`url("${source}")`;
        canvas.style.backgroundSize="100% 100%";
      }
      const regions=[...preview.querySelectorAll(":scope > div > div > .admin-component-region")];
      preview.replaceChildren(canvas,...regions);
    }
    if (block.name === "Acordeón") {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "admin-editor-faq-add";
      add.dataset["addFaq"] = "";
      add.textContent = "+ " + translate("Añadir pregunta");
      preview.append(add);
    }
    if (block.name === "Pasos") {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "admin-editor-faq-add";
      add.dataset["addStep"] = "";
      add.textContent = "+ " + translate("Añadir paso");
      preview.append(add);
      for (const title of preview.querySelectorAll("[data-editor-field=Elementos][data-editor-key]")) {
        const index = Number(title.getAttribute("data-editor-key"));
        if (index < 1) continue;
        const move = document.createElement("button");
        move.type = "button";
        move.className = "admin-editor-faq-add";
        move.dataset["moveStep"] = String(index);
        move.title = translate("Subir paso");
        move.setAttribute("aria-label", move.title);
        move.textContent = "↑";
        title.after(move);
      }
    }
    if (!preview.children.length) preview.textContent = translate(block.name);
    const nativeText=/^Título H[1-6]$/.test(block.name) || ["Párrafo","Cita","Divisor","Lista con viñetas","Lista numerada"].includes(block.name);
    if (!nativeText) element.append(button);
    else element.classList.add("admin-editor-widget-text");
    element.append(preview);
    return element.outerHTML;
  }

  function toEditor(blocks: EditorBlock[]) {
    return blocks.map(block => nativeMarkup(block) ?? widget(block)).join("");
  }

  function blockFor(element: Element): EditorBlock | undefined {
    const original=records.get(element.getAttribute(tokenAttribute) ?? "");
    if (!original) return undefined;
    const values={...original.values};
    for (const node of owned<HTMLElement>(element,"[data-editor-field]")) {
      const key=node.dataset["editorKey"];
      const field=node.dataset["editorField"] ?? "";
      if (field==="Texto de lista" && original.name==="Lista de tareas") {
        values[field] = sanitizeList(node.innerHTML);
        continue;
      }
      if (!isContentField(field,original.name) || !fields.get(original.name)?.includes(field)) continue;
      const raw=text(node).replace(/\u00a0/g," ");
      const multiline=node.hasAttribute("data-editor-multiline");
      const value=multiline ? raw.replace(/\n$/,"") : raw.replace(/[\r\n]+/g," ");
      if (key!==undefined && (field==="Celdas" || field==="Textos")) {
        if (value!==node.dataset["editorOriginal"]) values[field]=JSON.stringify({...mappedText(values[field]),[key]:value});
      } else if (key!==undefined && !multiline) {
        const position=Number(key);
        if (!Number.isInteger(position) || position<0 || position>=100) continue;
        const items=(values[field] ?? "").split("\n");
        while(items.length<=position)items.push("");
        items[position]=value;
        values[field]=items.join("\n");
      } else if (value!==node.dataset["editorOriginal"]) {
        values[field]=value;
        if (field==="Contenido" && original.name==="Lista de tareas") delete values["Texto de lista"];
      }
    }
    const slots={...original.slots};
    const tokens=new Set<string>();
    for (const region of owned<HTMLElement>(element,"[data-editor-region]")) {
      const key=region.dataset["editorRegion"] ?? "";
      if (!validSlot(original.name,key)) continue;
      slots[key]=[...region.children].flatMap(child=>{
        const token=child.getAttribute(tokenAttribute);
        if(!token || tokens.has(token))return [];
        const block=blockFor(child);
        if(!block)return [];
        tokens.add(token);
        return [block];
      });
    }
    for (const [key, children] of Object.entries(slots)) if (!children.length) delete slots[key];
    return {...original,values,...(Object.keys(slots).length ? {slots} : {slots:undefined})};
  }

  function fromEditor(html: string) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const result: EditorBlock[] = [];
    const ids = new Set<string>();
    let prose = "";
    function flush() {
      if (prose) result.push(...readEditorDocument(prose));
      prose = "";
    }
    for (const node of template.content.childNodes) {
      const token = node instanceof Element && node.getAttribute(tokenAttribute);
      const block = token && node instanceof Element ? blockFor(node) : undefined;
      if (block) {
        flush();
        if (!ids.has(block.id)) result.push(block);
        ids.add(block.id);
      } else if (node instanceof Element) {
        if (!token) prose += node.outerHTML;
      } else if (node.nodeType === Node.TEXT_NODE) {
        const escaped = document.createElement("span");
        escaped.textContent = node.textContent;
        prose += escaped.innerHTML;
      }
    }
    flush();
    return result.length ? result : [richText("")];
  }

  function pastedWidgets(html: string) {
    if (!html.includes(tokenAttribute)) return html;
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const element of template.content.querySelectorAll(`[${tokenAttribute}]`)) {
      const original = blockFor(element);
      if (original) element.outerHTML = widget(duplicateBlock(original));
      else {
        const text = document.createElement("p");
        text.textContent = element.textContent;
        element.replaceWith(text);
      }
    }
    return template.innerHTML;
  }

  function removeDuplicates(root: HTMLElement) {
    const seen = new Set<string>();
    for (const node of root.querySelectorAll(selector)) {
      if (!root.contains(node) || node.closest(".mce-offscreen-selection")) continue;
      const token=node.getAttribute(tokenAttribute) ?? "";
      if (seen.has(token)) node.remove();
      else seen.add(token);
    }
  }

  return {
    toEditor,
    fromEditor,
    widget,
    pastedWidgets,
    blockFor,
    removeDuplicates,
    itemBodies: (block: EditorBlock) => mappedText(block.values["Textos"]),
  };
}
