import { useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, Copy, Download, WrapText } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/prefs";
import { CopyButton, useCopied } from "@/components/common/ui";

const KEYWORDS = new Set(
  "const let var function return if else for while import from export default class new async await try catch throw true false null undefined server location listen root set echo curl unzip tar gzip sudo cd php GET POST PUT DELETE HTTP SELECT FROM WHERE AND OR INSERT UPDATE def print in of type interface extends public private static".split(" "),
);
const HASH = new Set(["bash", "sh", "yaml", "nginx", "python", "ini", "diff"]);
const SLASH = new Set(["js", "ts", "tsx", "php", "css", "jsonc"]);

type Tok = { c?: string; s: string };
export function tokenize(line: string, lang: string): Tok[] {
  const out: Tok[] = [];
  const re = /((?<![\w$"'])#.*$)|(\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][\w]*)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    let c: string | undefined;
    if (m[1] !== undefined) c = HASH.has(lang) ? "tok-c" : undefined;
    else if (m[2] !== undefined) c = SLASH.has(lang) ? "tok-c" : undefined;
    else if (m[3] !== undefined) c = "tok-s";
    else if (m[4] !== undefined) c = "tok-n";
    else if (m[5] !== undefined) c = KEYWORDS.has(m[5]) ? "tok-k" : line[re.lastIndex] === "(" ? "tok-f" : undefined;
    if ((m[1] !== undefined || m[2] !== undefined) && !c) {
      // not a comment in this language: rescan after the marker
      re.lastIndex = m.index + 1;
      continue;
    }
    if (m.index > last) out.push({ s: line.slice(last, m.index) });
    out.push(c ? { c, s: m[0] } : { s: m[0] });
    last = re.lastIndex;
  }
  if (last < line.length) out.push({ s: line.slice(last) });
  return out;
}

export type CodeFile = {
  name?: string;
  lang: string;
  code: string;
  lineNumbers?: boolean;
  highlightedRanges?: [number, number][];
  fold?: number;
  wrap?: boolean;
  stripDiffMarkers?: boolean;
};
type Mark = "add" | "del" | "note";
export function CodeBlock({ files, code, lang = "text", name, lineNumbers, highlight, marks, diff, fold, download, wrapToggle, editSource, fileContent }: {
  files?: CodeFile[]; code?: string; lang?: string; name?: string; lineNumbers?: boolean; highlight?: number[]; marks?: Record<number, Mark>; diff?: boolean; fold?: number; download?: boolean; wrapToggle?: boolean;
  editSource?: (index: number) => ReactNode;
  fileContent?: (index: number, file: CodeFile) => ReactNode;
}) {
  const t = useT();
  const list: CodeFile[] = files ?? [{ lang, code: code ?? "", ...(name ? { name } : {}) }];
  const [idx, setIdx] = useState(0);
  const [wrap, setWrap] = useState<boolean>();
  const [open, setOpen] = useState(false);
  const [copied, copy] = useCopied();
  const activeIndex = list[idx] ? idx : 0;
  const file = list[activeIndex];
  if (!file) return null;
  const wrapLines = wrap ?? file.wrap ?? false;
  const foldAt = file.fold ?? fold;
  const diffMode = diff || file.stripDiffMarkers;
  const plainCode = () => file.stripDiffMarkers ? file.code.replace(/^[+-]/gm, "") : file.code;
  const editableSource = editSource?.(activeIndex);
  const extra = fileContent?.(activeIndex, file);
  const all = file.code.split("\n");
  const folded = foldAt !== undefined && !open && all.length > foldAt;
  const lines = folded ? all.slice(0, foldAt) : all;
  const multi = list.length > 1;

  const save = () => {
    const url = URL.createObjectURL(new Blob([plainCode()], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name ?? `snippet.${file.lang}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <figure className="overflow-hidden rounded-md border bg-code text-[0.82rem]">
      <div className="flex items-center gap-1 border-b bg-muted/50 pr-1.5">
        {multi ? (
          <div role="tablist" aria-label={t("Archivos")} className="tx-scroll-x flex min-w-0 flex-1">
            {list.map((f, i) => (
              <button key={i} role="tab" type="button" aria-selected={i === activeIndex} onClick={() => { if(i!==activeIndex){setIdx(i);setWrap(undefined);setOpen(false);} }}
                className={cn("shrink-0 border-r px-3 py-2 font-mono text-xs", i === activeIndex ? "bg-code font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {f.name}
              </button>
            ))}
          </div>
        ) : (
          <span className="min-w-0 flex-1 truncate px-3 py-2 font-mono text-xs text-muted-foreground">{file.name ?? file.lang}</span>
        )}
        {wrapToggle ? (
          <button type="button" onClick={() => setWrap(!wrapLines)} aria-pressed={wrapLines} aria-label={t("Ajustar líneas")} className={cn("flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground", wrapLines && "bg-accent text-foreground")}>
            <WrapText className="size-3.5" aria-hidden />
          </button>
        ) : null}
        {download ? (
          <button type="button" onClick={save} aria-label={`${t("Descargar")} ${file.name ?? ""}`} className="flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground">
            <Download className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="relative">
        <pre tabIndex={0} className={cn("tx-scroll-x py-3 font-mono leading-[1.65]", wrapLines && "break-all whitespace-pre-wrap")}>
          <code className={cn("grid", !wrapLines && "min-w-max")}>
            {editableSource != null ? <span className="px-4 whitespace-pre-wrap">{editableSource}</span> : lines.map((ln, i) => {
              const n = i + 1;
              const mk: Mark | undefined = diffMode ? (ln.startsWith("+") ? "add" : ln.startsWith("-") ? "del" : undefined) : marks?.[n];
              const hl = highlight?.includes(n) || file.highlightedRanges?.some(([start, end]) => n >= start && n <= end);
              return (
                <span key={i} className={cn("flex pr-24 pl-4", mk === "add" && "bg-(--syn-add)", mk === "del" && "bg-(--syn-del)", (mk === "note" || hl) && "bg-(--syn-mark)")}>
                  {(file.lineNumbers ?? lineNumbers) ? <span aria-hidden className="mr-4 w-6 shrink-0 text-right text-muted-foreground/70 select-none">{n}</span> : null}
                  <span className="min-w-0 flex-1">
                    {tokenize(ln, diffMode ? "diff" : file.lang).map((tk, j) => (tk.c ? <span key={j} className={tk.c}>{tk.s}</span> : tk.s))}
                    {ln === "" ? "\u200b" : null}
                  </span>
                </span>
              );
            })}
          </code>
        </pre>
        {/* Stays in the corner while the code scrolls underneath */}
        <button type="button" onClick={() => copy(plainCode())} className={cn("absolute top-2 right-2 inline-flex h-7 items-center gap-1.5 rounded-md border bg-card px-2 font-sans text-xs font-medium text-muted-foreground shadow-xs hover:text-foreground", copied && "border-success text-success")}>
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span aria-live="polite">{copied ? "Copied!" : "Copy"}</span>
        </button>
      </div>
      {foldAt !== undefined && all.length > foldAt ? (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-center gap-1.5 border-t bg-muted/50 py-1.5 font-sans text-xs text-muted-foreground hover:text-foreground">
          <ChevronsUpDown className="size-3.5" aria-hidden />
          {open ? t("Plegar") : `${t("Mostrar")} ${all.length - foldAt} ${t("líneas más")}`}
        </button>
      ) : null}
      {extra && <div className="min-w-0 border-t bg-card px-3 py-2 font-sans">{extra}</div>}
    </figure>
  );
}

export function InlineCommand({ children }: { children: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border bg-code py-0.5 pr-0.5 pl-2 align-middle font-mono text-[0.82rem]">
      <span className="text-muted-foreground select-none" aria-hidden>$</span>
      <span className="min-w-0 break-all">{children}</span>
      <CopyButton text={children} className="size-6 border-0 bg-transparent" />
    </span>
  );
}
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="tx-kbd">{children}</kbd>;
}
