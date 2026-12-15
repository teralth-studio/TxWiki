import type { EditorBlock } from "@/data/admin/blocks";
import { splitEditorial } from "@/components/blocks/article-content";

const richTextName = "@rich-text";

export function richText(html: string): EditorBlock {
  return { id: crypto.randomUUID(), name: richTextName, values: { HTML: html } };
}

export function isRichText(block: EditorBlock) { return block.name === richTextName; }

export function readEditorDocument(html: string): EditorBlock[] {
  return splitEditorial(html).flatMap(part => part.block ? [part.block] : part.html?.trim() ? [richText(part.html)] : []);
}

