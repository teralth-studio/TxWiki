import { BLOCK_SPECS, type EditorBlock } from "./blocks";

export const maxNestedDepth = 4;
export const maxSlotBlocks = 40;

const editorialBlocks=new Set(BLOCK_SPECS.filter(spec=>!["Importación y exportación","Formato y herramientas"].includes(spec.family)
  && !spec.name.startsWith("Nota interna")).map(spec=>spec.name));
const codeTabs = new Set(["Código en varios lenguajes", "Conjunto de archivos"]);
const indexed = new Set(["Columnas", "Tabs", "Acordeón", "Pasos", "Cuadrícula de tarjetas", ...codeTabs]);
const body = new Set(["Cita", "Aviso", "Bloque de código", "Desplegable"]);

export function inlineSlots(name: string) {
  return indexed.has(name) || body.has(name) || name === "Tabla" || name.startsWith("Callout ");
}

export function validSlot(name: string, slot: string) {
  if (indexed.has(name)) {
    const limit = name === "Columnas" ? 4 : codeTabs.has(name) ? 2 : 100;
    return /^(0|[1-9][0-9]?)$/.test(slot) && Number(slot) < limit;
  }
  if (name === "Tabla") return /^(h|[0-9]|1[0-9]):[0-7]$/.test(slot);
  return slot === "body";
}

export function acceptsChild(parent: string, slot: string, child: string) {
  return validSlot(parent, slot) && editorialBlocks.has(child);
}

export function slotCount(slots: Record<string, unknown> | undefined) {
  return Math.max(0, ...Object.keys(slots ?? {}).filter(key => /^\d+$/.test(key)).map(key => Number(key) + 1));
}

export function findBlock(blocks: EditorBlock[], id: string): EditorBlock | undefined {
  for (const block of blocks) {
    if (block.id === id) return block;
    for (const children of Object.values(block.slots ?? {})) {
      const child = findBlock(children, id);
      if (child) return child;
    }
  }
  return undefined;
}

export function updateBlock(blocks: EditorBlock[], id: string, update: (block: EditorBlock) => EditorBlock): EditorBlock[] {
  return blocks.map(block => {
    if (block.id === id) return update(block);
    if (!block.slots) return block;
    return { ...block, slots: Object.fromEntries(Object.entries(block.slots)
      .map(([slot, children]) => [slot, updateBlock(children, id, update)])) };
  });
}

export function duplicateBlock(block: EditorBlock): EditorBlock {
  return { ...block, id: crypto.randomUUID(), ...(block.slots && {
    slots: Object.fromEntries(Object.entries(block.slots).map(([slot, children]) => [slot, children.map(duplicateBlock)])),
  }) };
}
