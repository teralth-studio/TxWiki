import { useEffect, useState, type ReactNode } from "react";
import DOMPurify from "dompurify";
import { useT } from "@/lib/prefs";

export type ListKind = "bullets" | "numbers" | "tasks";
export const listKinds = new Map<string, ListKind>([
  ["Lista con viñetas", "bullets"],
  ["Lista numerada", "numbers"],
  ["Lista de tareas", "tasks"],
]);
export const listContent = "Texto de lista";

export function sanitizeList(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["ul", "ol", "li", "p", "br", "div", "strong", "em", "b", "i", "u", "s", "a", "span", "code", "blockquote"],
    ALLOWED_ATTR: ["start", "value", "href", "title"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}

export function listHtml(kind: ListKind, values: Record<string, string>, fallback: string[] = []) {
  if (Object.hasOwn(values, listContent)) return sanitizeList(values[listContent] ?? "");
  const list = document.createElement(kind === "numbers" ? "ol" : "ul");
  const text = values["Contenido"];
  const items = text ? text.split(/\r?\n/).filter(item => item.trim()) : fallback;
  for (const item of items.length ? items : [""]) {
    const line = document.createElement("li");
    line.textContent = item;
    list.append(line);
  }
  return list.outerHTML;
}

export function listAsParagraphs(kind: ListKind, values: Record<string, string>) {
  const source=document.createElement("template");
  source.innerHTML=listHtml(kind,values);
  const result=document.createElement("template");
  function visit(parent: ParentNode) {
    for(const element of parent.children) {
      if(element.matches("ul,ol")) visit(element);
      else if(element.tagName==="LI") {
        const paragraph=document.createElement("p");
        for(const node of element.childNodes){
          if(node instanceof Element&&node.matches("ul,ol")) {
            if(paragraph.hasChildNodes()) {
              result.content.append(paragraph.cloneNode(true));
              paragraph.replaceChildren();
            }
            visit(node);
          } else if(node instanceof Element&&node.tagName==="P") {
            if(paragraph.hasChildNodes()) {
              result.content.append(paragraph.cloneNode(true));
              paragraph.replaceChildren();
            }
            result.content.append(node.cloneNode(true));
          } else paragraph.append(node.cloneNode(true));
        }
        if(paragraph.hasChildNodes())result.content.append(paragraph);
      } else result.content.append(element.cloneNode(true));
    }
  }
  visit(source.content);
  return result.innerHTML;
}

type Entry = { id: string; label: string; html: string; children: ListPart[] };
type ListPart = { list: "ul" | "ol"; start: number; entries: Entry[] } | { html: string };

function taskParts(container: ParentNode, prefix = ""): ListPart[] {
  return Array.from(container.children, (element, index) => {
    const list = element.tagName === "OL" ? "ol" : element.tagName === "UL" ? "ul" : null;
    if (!list) return { html: element.outerHTML };
    const start = Number(element.getAttribute("start")) || 1;
    const entries = Array.from(element.children, (node, itemIndex) => {
      const id = prefix + index + ":" + itemIndex;
      const content = document.createElement("div");
      const nested = document.createElement("div");
      for (const child of node.childNodes) {
        const branch = child instanceof Element && (child.tagName === "OL" || child.tagName === "UL");
        (branch ? nested : content).append(child.cloneNode(true));
      }
      return { id, label: content.textContent || "", html: content.innerHTML, children: taskParts(nested, id + "/") };
    });
    return { list, start, entries };
  });
}

function TaskList({ html, blockId }: { html: string; blockId: string }) {
  const t = useT();
  const key = "txwiki.tasks." + window.location.pathname + "." + blockId;
  const [checked, setChecked] = useState<string[]>([]);
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      setChecked(Array.isArray(stored) ? stored.filter((value): value is string => typeof value === "string") : []);
    } catch { setChecked([]); }
  }, [key]);
  const template = document.createElement("template");
  template.innerHTML = html;
  const parts = taskParts(template.content);
  const ids = (parts: ListPart[]): string[] => parts.flatMap(part => "list" in part
    ? part.entries.flatMap(entry => [entry.id, ...ids(entry.children)]) : []);
  const taskIds=ids(parts);
  function toggle(id: string) {
    const next = checked.includes(id) ? checked.filter(value => value !== id) : [...checked, id];
    setChecked(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
  }
  function view(parts: ListPart[]): ReactNode {
    return parts.map((part, index) => {
      if (!("list" in part)) return <div key={index} dangerouslySetInnerHTML={{ __html: part.html }}/>;
      const Tag = part.list;
      return <Tag key={index} start={part.start} className="list-none! space-y-1 pl-4!">
        {part.entries.map(entry => <li key={entry.id} className="mt-0!">
          <div className="flex items-start gap-2">
            <input type="checkbox" aria-label={entry.label || t("Elemento")} className="mt-1 size-4 accent-primary" checked={checked.includes(entry.id)}
              onChange={() => toggle(entry.id)}/>
            <div className="min-w-0" dangerouslySetInnerHTML={{ __html: entry.html }}/>
          </div>
          {view(entry.children)}
        </li>)}
      </Tag>;
    });
  }
  return <div className="rounded-md border bg-card p-4">
    <p className="tx-label mb-2">{t("Tu progreso")} · {taskIds.filter(id => checked.includes(id)).length}/{taskIds.length}</p>
    {view(parts)}
  </div>;
}

export function ListBlock({ kind, values, blockId }: { kind: ListKind; values: Record<string, string>; blockId: string }) {
  const html = listHtml(kind, values);
  return kind === "tasks" ? <TaskList html={html} blockId={blockId}/> : <div dangerouslySetInnerHTML={{ __html: html }}/>;
}
