import type { Editor } from "tinymce";

const handleSelector = "[data-edit-component]";
const blockSelector = "[data-editor-block]";
const temporarySelector = ".mce-offscreen-selection, [data-mce-bogus]";
type Drop = { target: HTMLElement; after: boolean };
type Drag = {
  handle: HTMLElement;
  block: HTMLElement;
  parent: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  active: boolean;
};

export function bindClassicBlockDrag(host: HTMLElement, getEditor: () => Editor | null, changed: (editor: Editor) => void) {
  let drag: Drag | undefined;
  let drop: Drop | undefined;
  let draggedHandle: HTMLElement | undefined;

  function locate(target: EventTarget | null) {
    const handle = target instanceof Element ? target.closest<HTMLElement>(handleSelector) : null;
    const block = handle?.closest<HTMLElement>(blockSelector);
    const parent = block?.parentElement;
    if (!handle || !block || !parent || !host.contains(block) || block.closest(temporarySelector)) return;
    if (parent !== host && !parent.hasAttribute("data-editor-region")) return;
    return { handle, block, parent };
  }

  function siblings(parent: HTMLElement) {
    return Array.from(parent.children).filter((child): child is HTMLElement =>
      child instanceof HTMLElement && !child.matches(temporarySelector));
  }

  function showDrop(next?: Drop) {
    drop?.target.removeAttribute("data-editor-drop");
    drop = next;
    drop?.target.setAttribute("data-editor-drop", drop.after ? "after" : "before");
  }

  function reorder(block: HTMLElement, destination: Drop) {
    const editor = getEditor();
    const parent = block.parentElement;
    if (!editor || !parent || destination.target.parentElement !== parent) return;
    const reference = destination.after ? destination.target.nextSibling : destination.target;
    if (reference === block || reference === block.nextSibling) return;
    editor.undoManager.transact(() => parent.insertBefore(block, reference));
    changed(editor);
  }

  function reset() {
    const current = drag;
    drag = undefined;
    showDrop();
    current?.block.removeAttribute("data-editor-dragging");
    if (current?.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
  }

  function pointerDown(event: PointerEvent) {
    if (drag || !event.isPrimary || event.button !== 0) return;
    draggedHandle = undefined;
    const source = locate(event.target);
    if (source && getEditor()) {
      drag = { ...source, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false };
    }
  }

  function findDrop(current: Drag, event: PointerEvent): Drop | undefined {
    const hit = host.ownerDocument.elementFromPoint(event.clientX, event.clientY);
    if (!hit || !current.parent.contains(hit)) return;
    const items = siblings(current.parent);
    for (const target of items) {
      const rect = target.getBoundingClientRect();
      if (!rect.height) continue;
      if (target === current.block && event.clientY >= rect.top && event.clientY <= rect.bottom) return;
      if (event.clientY < rect.top + rect.height / 2) return { target, after: false };
    }
    const last = items.at(-1);
    return last && last !== current.block ? { target: last, after: true } : undefined;
  }

  function pointerMove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.handle.setPointerCapture(event.pointerId);
      drag.active = true;
      drag.block.setAttribute("data-editor-dragging", "");
      draggedHandle = drag.handle;
    }
    event.preventDefault();
    showDrop(findDrop(drag, event));
  }

  function pointerEnd(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { block, active } = drag;
    const destination = active && event.type === "pointerup" ? findDrop(drag, event) : undefined;
    reset();
    if (destination && destination.target !== block) reorder(block, destination);
  }

  function lostCapture(event: PointerEvent) {
    if (drag?.active && event.target === drag.handle) pointerEnd(event);
  }

  function click(event: MouseEvent) {
    if (!draggedHandle || event.detail === 0 || !draggedHandle.contains(event.target as Node)) return;
    draggedHandle = undefined;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function keyDown(event: KeyboardEvent) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const source = locate(event.target);
    if (!source) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const items = siblings(source.parent);
    const after = event.key === "ArrowDown";
    const target = items[items.indexOf(source.block) + (after ? 1 : -1)];
    if (target) {
      reorder(source.block, { target, after });
      source.handle.focus({ preventScroll: true });
      source.block.scrollIntoView({ block: "nearest" });
    }
  }

  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  host.addEventListener("pointerdown", pointerDown, options);
  host.addEventListener("pointermove", pointerMove, options);
  host.ownerDocument.addEventListener("pointerup", pointerEnd, options);
  host.ownerDocument.addEventListener("pointercancel", pointerEnd, options);
  host.addEventListener("lostpointercapture", lostCapture, options);
  host.addEventListener("click", click, options);
  host.addEventListener("keydown", keyDown, options);
  return () => { listeners.abort(); reset(); };
}
