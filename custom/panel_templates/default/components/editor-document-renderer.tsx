import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server.browser";
import type { EditorBlock } from "@/data/admin/blocks";
import { EditorialTranslations, useT } from "@/lib/prefs";
import { Prose } from "@/components/blocks/basic";
import { EditorBlockView } from "@/components/blocks/editor-blocks";
import { encodeEditorBlock } from "@/components/blocks/article-content";
import { isRichText } from "./editor-document";

export function useEditorDocumentRenderer() {
  const cache = useQueryClient();
  const translate = useT();
  return function renderDocument(document: EditorBlock[]) {
    function renderBlock(block: EditorBlock): string {
      return encodeEditorBlock(block, renderToStaticMarkup(
        <QueryClientProvider client={cache}><EditorialTranslations value={translate}>
          <Prose><EditorBlockView blockId={block.id} name={block.name} values={block.values}/></Prose>
        </EditorialTranslations></QueryClientProvider>
      ), renderBlock);
    }
    return document.map(block => isRichText(block) ? block.values["HTML"] || "" : renderBlock(block)).join("");
  };
}
