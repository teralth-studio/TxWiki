import { safeLink } from "@/lib/presentation";
import { readPageEmbed } from "@wiki-client/endpoints";

type Translate = (key: string, vars?: Record<string, string | number>) => string;
function button(label: string, action: () => void) {
  const value = document.createElement("button");
  value.type = "button";
  value.textContent = label;
  value.addEventListener("click", action);
  return value;
}

export function attachReaderControls(root: HTMLElement, t: Translate, lang: string, space: string) {
  const cleanup: (() => void)[] = [];
  const controller = new AbortController();
  const scoped = "txwiki.reader:" + location.pathname;
  const store = (key: string, value: string) => { try { localStorage.setItem(scoped + key, value); } catch {} };
  const stored = (key: string) => { try { return localStorage.getItem(scoped + key); } catch { return null; } };

  for (const [index, checkbox] of [...root.querySelectorAll<HTMLInputElement>("[data-reader-tasks] input[type=checkbox], .wiki-reader-tasks input[type=checkbox]")].entries()) {
    const label = checkbox.parentElement?.textContent?.trim() || t("Tareas");
    const key = ":task:" + index + ":" + label.slice(0, 80);
    checkbox.disabled = false;
    checkbox.checked = stored(key) === "true" || stored(key) === null && checkbox.checked;
    checkbox.setAttribute("aria-label", label);
    const change = () => store(key, String(checkbox.checked));
    checkbox.addEventListener("change", change);
    cleanup.push(() => checkbox.removeEventListener("change", change));
  }

  for (const node of root.querySelectorAll<HTMLElement>("[data-spoiler]")) {
    if (node.tagName === "DETAILS") continue;
    const content = document.createElement("span");
    content.append(...node.childNodes);
    content.hidden = true;
    const control = button(t("Mostrar"), () => {
      content.hidden = !content.hidden;
      control.textContent = t(content.hidden ? "Mostrar" : "Ocultar");
      control.setAttribute("aria-expanded", String(!content.hidden));
    });
    control.className = "tx-reader-button";
    control.setAttribute("aria-expanded", "false");
    node.append(control, content);
    cleanup.push(() => node.replaceChildren(...content.childNodes));
  }

  for (const term of root.querySelectorAll<HTMLElement>("[data-glossary]")) {
    const definition = document.createElement("span");
    const control = button(term.textContent || "", () => { definition.hidden = !definition.hidden; });
    definition.textContent = term.dataset["glossary"] || "";
    definition.role = "tooltip";
    definition.hidden = true;
    control.className = "tx-reader-term";
    control.addEventListener("focus", () => { definition.hidden = false; });
    control.addEventListener("blur", () => { definition.hidden = true; });
    control.addEventListener("keydown", e => { if (e.key === "Escape") definition.hidden = true; });
    term.append(control, definition);
    const original = term.firstChild;
    if (original !== control) original?.remove();
    cleanup.push(() => term.replaceChildren(control.textContent));
  }

  const vars = [...root.querySelectorAll<HTMLElement>("[data-variable]")];
  if (vars.length) {
    const values = new Map<string, string>();
    const tokens: [Text, string][] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest("pre, code, [data-variable]") || !/\{[A-Za-z0-9_-]+\}/.test(node.textContent || "")) continue;
      tokens.push([node as Text, node.textContent || ""]);
    }
    const draw = () => tokens.forEach(([node, original]) => { node.data = original.replace(/\{([A-Za-z0-9_-]+)\}/g, (value, name) => values.get(name) ?? value); });
    for (const variable of vars) {
      const name = variable.dataset["variable"] || "";
      if (!/^[A-Za-z0-9_-]+$/.test(name)) continue;
      const label = document.createElement("label"), field = document.createElement("input");
      field.value = stored(":var:" + name) ?? variable.dataset["default"] ?? "";
      field.maxLength = 256;
      label.className = "tx-reader-variable";
      label.append(variable.textContent || name, field);
      variable.append(label);
      const original = variable.firstChild;
      if (original !== label) original?.remove();
      values.set(name, field.value);
      field.oninput = () => { values.set(name, field.value); store(":var:" + name, field.value); draw(); };
      cleanup.push(() => variable.replaceChildren(label.firstChild?.textContent || name));
    }
    draw();
    cleanup.push(() => tokens.forEach(([node, value]) => { node.data = value; }));
  }

  for (const item of root.querySelectorAll<HTMLElement>(".wiki-copyable")) {
    const text = item.textContent || "";
    const control = button(t("Copiar"), () => { void navigator.clipboard?.writeText(text).catch(() => {}); });
    control.className = "tx-reader-button";
    item.append(control);
    cleanup.push(() => control.remove());
  }

  for (const gallery of root.querySelectorAll<HTMLElement>("[data-gallery]")) {
    const images = [...gallery.querySelectorAll<HTMLImageElement>("img")];
    const dialog = document.createElement("dialog");
    dialog.className = "tx-reader-media";
    dialog.setAttribute("aria-label", t("Visor de imágenes"));
    const zoom = document.createElement("img");
    const close = button(t("Cerrar"), () => dialog.close());
    close.className = "tx-reader-button";
    dialog.append(close, zoom);
    root.append(dialog);
    cleanup.push(() => dialog.remove());
    const pick = (image: HTMLImageElement) => { zoom.src = image.src; zoom.alt = image.alt; dialog.showModal(); };
    for (const image of images) {
      const trigger = button(image.alt || t("Abrir imagen"), () => pick(image));
      trigger.className = "tx-reader-image";
      trigger.setAttribute("aria-label", image.alt || t("Abrir imagen"));
      image.replaceWith(trigger);
      trigger.replaceChildren(image);
      cleanup.push(() => trigger.replaceWith(image));
    }
  }

  for (const figure of root.querySelectorAll<HTMLElement>(".wiki-before-after")) {
    const [before, after] = figure.querySelectorAll("img");
    if (!before || !after) continue;
    const range = document.createElement("input");
    range.type = "range";
    range.value = "50";
    range.setAttribute("aria-label", t("Comparar imágenes"));
    const draw = () => { after.style.clipPath = `inset(0 ${100 - Number(range.value)}% 0 0)`; range.setAttribute("aria-valuetext", range.value + "%"); };
    range.oninput = draw;
    figure.classList.add("tx-image-compare");
    figure.append(range);
    draw();
    cleanup.push(() => { range.remove(); figure.classList.remove("tx-image-compare"); after.style.removeProperty("clip-path"); });
  }

  for (const point of root.querySelectorAll<HTMLElement>("[data-hotspot-x][data-hotspot-y]")) {
    const x = Number(point.dataset["hotspotX"]), y = Number(point.dataset["hotspotY"]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) continue;
    const caption = document.createElement("span");
    caption.textContent = point.textContent;
    caption.hidden = true;
    const hotspot = button("+", () => { caption.hidden = !caption.hidden; hotspot.setAttribute("aria-expanded", String(!caption.hidden)); });
    hotspot.className = "tx-reader-button";
    hotspot.setAttribute("aria-expanded", "false");
    hotspot.setAttribute("aria-label", t("Detalles"));
    point.classList.add("tx-reader-spot");
    point.style.left = x + "%";
    point.style.top = y + "%";
    point.replaceChildren(hotspot, caption);
    cleanup.push(() => { point.replaceChildren(caption.textContent); point.classList.remove("tx-reader-spot"); });
  }

  for (const embed of root.querySelectorAll<HTMLElement>(".wiki-page-embed[data-page-id]")) {
    const id = embed.dataset["pageId"] || "";
    if (!/^\d+$/.test(id)) continue;
    const original = [...embed.childNodes];
    void readPageEmbed<{ page: { slug: string; title: string; excerpt: string; image?: string } }>(id, lang, { space, signal: controller.signal }).then(({ page }) => {
      if (controller.signal.aborted || !page) return;
      const anchor = document.createElement("a");
      anchor.href = (space === "main" ? "/" : "/" + encodeURIComponent(space) + "/") + encodeURIComponent(page.slug);
      anchor.textContent = page.title;
      const excerpt = document.createElement("p");
      excerpt.textContent = page.excerpt;
      const img = document.createElement("img");
      const image = safeLink(page.image, ["https:"]);
      if (image) { img.src = image; img.alt = ""; img.loading = "lazy"; }
      embed.replaceChildren(...(image ? [img] : []), anchor, excerpt);
    }).catch(() => {});
    cleanup.push(() => embed.replaceChildren(...original));
  }
  return () => {
    controller.abort();
    cleanup.reverse().forEach(dispose => dispose());
  };
}
