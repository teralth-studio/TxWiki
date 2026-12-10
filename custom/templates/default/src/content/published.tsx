import DOMPurify from "dompurify";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CodeBlock, tokenize, type CodeFile } from "@/components/blocks/code";
import { attachReaderControls } from "./reader-controls";
import { slugify } from "@/data/wiki";
import { api } from "@/lib/api";
import { usePrefs } from "@/lib/prefs";

let nextElementId = 0;
const elementId = () => "tx-published-" + ++nextElementId;

export function PublishedHtml({ html, title, space = "main" }: { html: string; title?: string; space?: string }) {
  const { t, theme, lang } = usePrefs();
  const [code, setCode] = useState<{ host: HTMLElement; files: CodeFile[]; lineNumbers: boolean; fold: number | undefined }[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const rendered = useMemo(() => {
    const contents = DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true, ADD_TAGS: ["iframe"], ADD_ATTR: ["sandbox", "allow", "referrerpolicy", "loading"],
      FORBID_TAGS: ["form", "style", "script", "object", "embed", "base", "svg", "math"],
      FORBID_ATTR: ["srcdoc", "name"],
    });
    for (const table of contents.querySelectorAll("table")) {
      const wrapper = document.createElement("div");
      wrapper.className = "tx-scroll-x";
      table.replaceWith(wrapper);
      wrapper.append(table);
    }
    for (const pre of contents.querySelectorAll("pre")) {
      if (!pre.hasAttribute("data-diagram") && !pre.closest(".wiki-code-group, .wiki-code-tabs") && !pre.querySelector("code")) {
        const code = document.createElement("code");
        code.textContent = pre.textContent;
        pre.replaceChildren(code);
      }
    }
    const titleId = title === undefined ? "" : slugify(title) || "article-title";
    const first = contents.firstElementChild;
    if (title !== undefined && first?.tagName === "H1" && first.childElementCount === 0 &&
        [...first.attributes].every(attribute => attribute.name === "id" && attribute.value === titleId) &&
        first.textContent.trim() === title.trim()) first.remove();
    const ids = new Set(titleId ? [titleId] : []);
    for (const heading of contents.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")) {
      const stem = heading.id || slugify(heading.textContent || "") || "section";
      let id = stem, counter = 2;
      while (ids.has(id) || document.getElementById(id) && !document.getElementById(id)?.closest("[data-published]")) id = stem + "-" + counter++;
      ids.add(id);
      heading.id = id;
    }
    for (const hidden of contents.querySelectorAll("[data-internal]")) hidden.remove();
    for (const frame of contents.querySelectorAll("iframe")) {
      if (!frame.getAttribute("src")?.startsWith("https://")) { frame.remove(); continue; }
      frame.setAttribute("sandbox", "allow-scripts allow-presentation");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.setAttribute("loading", "lazy");
    }
    const holder = document.createElement("div");
    holder.append(contents);
    return holder.innerHTML;
  }, [html, title]);
  const markup = useMemo(() => ({ __html: rendered }), [rendered]);
  useEffect(() => {
    const container = root.current;
    if (!container) return;
    const groups = [...container.querySelectorAll<HTMLElement>(".wiki-code-group, .wiki-code-tabs")];
    const widgets = groups.flatMap(group => {
      const entries = [...group.querySelectorAll<HTMLElement>(":scope > .wiki-code-file")];
      if (!entries.length) return [];
      const files = entries.map(file => ({
        name: (file.dataset["filename"] || "code.txt").replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80),
        lang: file.dataset["language"] || "text",
        code: file.querySelector("pre")?.textContent || "",
        highlight: (file.dataset["highlight"] || "").split(/[ ,]+/).map(Number).filter(value => Number.isSafeInteger(value) && value > 0),
        lineNumbers: file.dataset["lineNumbers"] === "true",
      }));
      const host = document.createElement("div");
      group.before(host);
      group.hidden = true;
      return [{ host, files, lineNumbers: entries.some(node => node.dataset["lineNumbers"] === "true"), fold: entries.some(node => node.dataset["collapsed"] === "true") ? 15 : undefined }];
    });
    setCode(widgets);
    return () => {
      for (const item of widgets) item.host.remove();
      for (const group of groups) group.hidden = false;
    };
  }, [rendered]);
  useEffect(() => {
    return root.current ? attachReaderControls(root.current, t, lang, space) : undefined;
  }, [rendered, lang, space]);

  useEffect(() => {
    const container = root.current;
    if (!container) return;
    let mounted = true;
    const abort = new AbortController();
    const intervals: number[] = [];
    const controls: HTMLElement[] = [];
    for (const tabs of container.querySelectorAll(".wiki-tabs")) {
      const panes = [...tabs.querySelectorAll<HTMLElement>(":scope > .wiki-tab")];
      if (panes.length < 2) continue;
      const list = document.createElement("div");
      list.className = "tx-published-tabs";
      list.setAttribute("role", "tablist");
      const buttons = panes.map((pane, index) => {
        const button = document.createElement("button");
        const heading = pane.querySelector("h2,h3,h4,h5,h6");
        button.type = "button";
        button.role = "tab";
        button.id = elementId();
        button.textContent = heading?.textContent || String(index + 1);
        pane.role = "tabpanel";
        pane.id ||= elementId();
        pane.setAttribute("aria-labelledby", button.id);
        button.setAttribute("aria-controls", pane.id);
        button.addEventListener("click", () => activate(index));
        button.addEventListener("keydown", event => {
          if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const i = event.key === "Home" ? 0 : event.key === "End" ? panes.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : panes.length - 1)) % panes.length;
          activate(i);
          buttons[i]?.focus();
        });
        list.append(button);
        return button;
      });
      function activate(index: number) {
        panes.forEach((pane, i) => { pane.hidden = i !== index; });
        buttons.forEach((button, i) => {
          button.tabIndex = i === index ? 0 : -1;
          button.setAttribute("aria-selected", String(i === index));
        });
      }
      activate(0);
      tabs.prepend(list);
      controls.push(list);
    }
    const formulas = [...container.querySelectorAll<HTMLElement>("[data-math]")];
    if (formulas.length) void import("katex").then(({ default: katex }) => {
      if (!mounted) return;
      for (const node of formulas) {
        const source = node.dataset["equationSource"] || node.textContent || "";
        node.dataset["equationSource"] = source;
        try {
          katex.render(source, node, { displayMode: node.dataset["math"] === "block", trust: false, maxExpand: 100, maxSize: 20, throwOnError: true });
        } catch { node.textContent = source; }
      }
    });
    for (const node of container.querySelectorAll<HTMLTimeElement>("time[data-countdown]")) {
      const deadline = Date.parse(node.dateTime);
      if (!Number.isFinite(deadline)) continue;
      const update = () => {
        const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        if (!seconds && node.dataset["zero"]) { node.textContent = node.dataset["zero"]; return; }
        const hh = String(Math.floor(seconds / 3600) % 24).padStart(2, "0");
        const mm = String(Math.floor(seconds / 60) % 60).padStart(2, "0");
        const ss = String(seconds % 60).padStart(2, "0");
        node.textContent = `${node.dataset["title"] ? node.dataset["title"] + " · " : ""}${Math.floor(seconds / 86400)}d ${hh}:${mm}:${ss}`;
      };
      update();
      if (deadline > Date.now()) intervals.push(window.setInterval(update, 1000));
    }
    for (const code of container.querySelectorAll("pre > code")) {
      if (code.closest(".wiki-code-group, .wiki-code-tabs, [data-diagram]")) continue;
      const pre = code.parentElement!;
      const language = [...code.classList, ...pre.classList].find(name => name.startsWith("language-"))?.slice(9);
      const source = code.textContent || "";
      if (language && language !== "text" && !code.childElementCount && source.length <= 30000) {
        const highlighted = document.createDocumentFragment();
        const alias: Record<string, string> = { javascript: "js", typescript: "ts", shell: "sh", yml: "yaml", py: "python" };
        source.split("\n").forEach((line, index) => {
          if (index) highlighted.append("\n");
          for (const part of tokenize(line, alias[language] || language)) {
            if (!part.c) highlighted.append(part.s);
            else {
              const token = document.createElement("span");
              token.className = part.c;
              token.textContent = part.s;
              highlighted.append(token);
            }
          }
        });
        code.replaceChildren(highlighted);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tx-published-copy";
      button.textContent = t("Copiar");
      const copy = () => void navigator.clipboard?.writeText(code.textContent || "").then(() => { button.textContent = t("Copiado"); }).catch(() => {});
      button.addEventListener("click", copy);
      pre.before(button);
      controls.push(button);
    }
    for (const node of container.querySelectorAll<HTMLElement>("[data-diagram]")) {
      const source = node.dataset["diagramSource"] || node.textContent || "";
      if (!source || source.length > 30000) continue;
      node.dataset["diagramSource"] = source;
      const render = async () => {
        if (node.dataset["diagram"] === "plantuml") {
          return (await api<{ svg: string }>("/api/diagram/plantuml", { method: "POST", body: { source }, signal: abort.signal })).svg;
        }
        const { default: mermaid } = await import("mermaid");
        if (!mounted) return "";
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", htmlLabels: false, flowchart: { htmlLabels: false }, theme: theme === "dark" ? "dark" : "default", maxTextSize: 30000, maxEdges: 200 });
        const id = elementId();
        return (await mermaid.render(id, source)).svg;
      };
      void render().then(svg => {
        if (mounted && svg) node.innerHTML = DOMPurify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ["a", "foreignObject", "script", "style"],
        });
      }).catch(() => { if (mounted) node.textContent = source; });
    }
    return () => {
      mounted = false;
      abort.abort();
      for (const timer of intervals) window.clearInterval(timer);
      for (const button of controls) button.remove();
    };
  }, [rendered, theme]);
  return <>
    <div ref={root} data-published aria-label={t("Contenido de la página")} dangerouslySetInnerHTML={markup} />
    {code.map((item, i) => createPortal(<CodeBlock files={item.files} lineNumbers={item.lineNumbers} {...(item.fold ? { fold: item.fold } : {})} download wrapToggle />, item.host, i))}
  </>;
}
