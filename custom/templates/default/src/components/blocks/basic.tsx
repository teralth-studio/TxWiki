import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpRight, BookOpen, Check, CheckCircle2, ChevronRight, File, FileText, Folder, Hash, Info, Sparkles, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/prefs";
import { PAGES, slugify } from "@/data/wiki";
import { USERS } from "@/data/users";
import { CopyButton, PageLink, useCopied } from "@/components/common/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/* ---------- Prose root: shared state for synced tabs and reader variables ---------- */
type ProseState = {
  tabs: Record<string, string>;
  setTab: (group: string, v: string) => void;
  vars: Record<string, string>;
  setVar: (name: string, v: string) => void;
};
const ProseCtx = createContext<ProseState | null>(null);
export function Prose({ children, className }: { children: ReactNode; className?: string }) {
  const [tabs, setTabs] = useState<Record<string, string>>({});
  const [vars, setVars] = useState<Record<string, string>>({ dominio: "docs.example.org", token: "txw_live_3f9a" });
  const value = useMemo<ProseState>(
    () => ({
      tabs,
      vars,
      setTab: (g, v) => setTabs((s) => ({ ...s, [g]: v })),
      setVar: (n, v) => setVars((s) => ({ ...s, [n]: v })),
    }),
    [tabs, vars],
  );
  return (
    <ProseCtx.Provider value={value}>
      <div className={cn("tx-prose", className)}>{children}</div>
    </ProseCtx.Provider>
  );
}
function useProse(): ProseState {
  const v = useContext(ProseCtx);
  if (!v) throw new Error("Editorial blocks must render inside <Prose>");
  return v;
}

/* ---------- Headings with # copy-link ---------- */
export function Heading({ level, id, children, editable }: { level: 1 | 2 | 3 | 4 | 5 | 6; id?: string; children: string; editable?: ReactNode }) {
  const t = useT();
  const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  const hid = id ?? slugify(children);
  const [copied, copy] = useCopied();
  if (editable) return <Tag>{editable}</Tag>;
  return (
    <Tag id={hid} data-title={children}>
      {children}
      <button
        type="button"
        onClick={() => copy(`${window.location.origin}${window.location.pathname}#${hid}`)}
        aria-label={copied ? t("Enlace copiado") : `${t("Copiar enlace a la sección")}: ${children}`}
        className={cn("ml-1.5 inline-flex size-6 items-center justify-center rounded align-middle text-muted-foreground/60 hover:bg-accent hover:text-foreground", copied && "text-success")}
      >
        {copied ? <Check className="size-3.5" aria-hidden /> : <Hash className="size-3.5" aria-hidden />}
      </button>
    </Tag>
  );
}

/* ---------- Inline text from sample data: `code`, **bold**, [link](path) ---------- */
export function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
        if (p.startsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
        const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
        if (m) return <PageLink key={i} path={m[2] ?? ""}>{m[1]}</PageLink>;
        return p;
      })}
    </>
  );
}

/* ---------- Callouts ---------- */
export type CalloutKind = "info" | "success" | "warning" | "error" | "custom";
const CALLOUT: Record<CalloutKind, { cls: string; icon: ReactNode }> = {
  info: { cls: "border-info/35 bg-info-soft [--c:var(--info)]", icon: <Info className="size-4" aria-hidden /> },
  success: { cls: "border-success/35 bg-success-soft [--c:var(--success)]", icon: <CheckCircle2 className="size-4" aria-hidden /> },
  warning: { cls: "border-warning/35 bg-warning-soft [--c:var(--warning)]", icon: <AlertTriangle className="size-4" aria-hidden /> },
  error: { cls: "border-danger/35 bg-danger-soft [--c:var(--danger)]", icon: <XCircle className="size-4" aria-hidden /> },
  custom: { cls: "border-primary/35 bg-tint [--c:var(--link)]", icon: <Sparkles className="size-4" aria-hidden /> },
};
export function Callout({ kind = "info", title, children, collapsible, defaultOpen, icon, accent }: { kind?: CalloutKind; title: ReactNode; children: ReactNode; collapsible?: boolean; defaultOpen?: boolean; icon?: string | undefined; accent?: string | undefined }) {
  const c = CALLOUT[kind];
  const edge = accent && /^#[a-f0-9]{6}$/i.test(accent) ? accent : undefined;
  const decoration = { "data-callout": kind, style: { borderInlineStartWidth: 4, borderInlineStartColor: edge ?? "var(--c)" } };
  const head = (
    <>
      <span aria-hidden="true" className="text-(color:--c)">{icon === "fa-book" ? <BookOpen className="size-4"/> : icon && Object.hasOwn(CALLOUT,icon) ? CALLOUT[icon as CalloutKind].icon : c.icon}</span>
      <span className="min-w-0 flex-1 font-semibold text-(color:--c)">{title}</span>
    </>
  );
  if (collapsible) {
    return (
      <details {...decoration} open={defaultOpen} className={cn("group rounded-md border text-[0.94rem]", c.cls)}>
        <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-md px-4 py-3 [&::-webkit-details-marker]:hidden">
          {head}
          <ChevronRight className="size-4 shrink-0 text-(color:--c) transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <div className="space-y-2 px-4 pb-3.5 pl-10.5">{children}</div>
      </details>
    );
  }
  return (
    <div {...decoration} role="note" className={cn("rounded-md border px-4 py-3 text-[0.94rem]", c.cls)}>
      <p className="flex items-center gap-2.5">{head}</p>
      <div className="mt-1 space-y-2 pl-6.5">{children}</div>
    </div>
  );
}

export function Spoiler({ label, children }: { label?: string; children: ReactNode }) {
  const t = useT();
  return (
    <details className="group rounded-md border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-4 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        {label ?? t("Mostrar contenido oculto")}
      </summary>
      <div className="space-y-2 border-t px-4 py-3 text-[0.94rem]">{children}</div>
    </details>
  );
}
export function InlineSpoiler({ children }: { children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      aria-expanded={open}
      aria-label={open ? undefined : t("Texto oculto. Pulsa para revelar")}
      className={cn("rounded px-1 align-baseline transition-colors", open ? "bg-muted" : "bg-foreground text-transparent select-none hover:bg-foreground/80")}
    >
      <span aria-hidden={!open}>{children}</span>
    </button>
  );
}
export function Faq({ items, editQuestion }: { items: { q: string; a: ReactNode; open?: boolean }[]; editQuestion?: (index: number) => ReactNode }) {
  return (
    <div className="divide-y rounded-md border">
      {items.map((it, index) => (
        <details key={index} className="group" open={editQuestion ? true : it.open}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-medium [&::-webkit-details-marker]:hidden">
            {editQuestion ? editQuestion(index) : it.q}
            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
          </summary>
          <div className="px-4 pb-4 text-[0.94rem] text-muted-foreground">{it.a}</div>
        </details>
      ))}
    </div>
  );
}

/* ---------- Structure ---------- */
export function Steps({ items, editTitle }: { items: { title: string; body: ReactNode }[]; editTitle?: (index: number) => ReactNode }) {
  return (
    <ol className="list-none! space-y-0 pl-0!">
      {items.map((s, i) => (
        <li key={editTitle ? i : s.title} className="relative mt-0! pb-5 pl-11 last:pb-0">
          <span className="absolute top-0 left-0 flex size-7 items-center justify-center rounded-full border border-border-strong bg-card font-mono text-xs font-medium">{i + 1}</span>
          {i < items.length - 1 ? <span className="absolute top-8 bottom-1 left-3.5 w-px bg-border" aria-hidden /> : null}
          <p className="pt-0.5 font-semibold">{editTitle ? editTitle(i) : s.title}</p>
          <div className="mt-1 text-[0.94rem] text-muted-foreground">{s.body}</div>
        </li>
      ))}
    </ol>
  );
}
export function Badge({ tone = "muted", children }: { tone?: "muted" | "info" | "success" | "warning" | "danger" | "accent"; children: ReactNode }) {
  const tones = {
    muted: "bg-muted text-muted-foreground",
    info: "border-info/30 bg-info-soft text-info",
    success: "border-success/30 bg-success-soft text-success",
    warning: "border-warning/30 bg-warning-soft text-warning",
    danger: "border-danger/30 bg-danger-soft text-danger",
    accent: "border-primary/30 bg-tint text-link",
  };
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-px align-middle font-mono text-[0.7rem] font-medium tracking-wide uppercase", tones[tone])}>{children}</span>;
}
export type FileNode = { name: string; note?: string; children?: FileNode[]; highlight?: boolean };
export function FileTree({ nodes }: { nodes: FileNode[] }) {
  const render = (ns: FileNode[], depth: number): ReactNode => (
    <ul className={cn("list-none! pl-0!", depth > 0 && "ml-2.5 border-l pl-3!")}>
      {ns.map((n) => (
        <li key={n.name} className="mt-0!">
          <span className={cn("flex items-center gap-2 py-0.5", n.highlight && "font-semibold text-link")}>
            {n.children ? <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> : <File className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
            <span className="min-w-0">{n.name}{n.children ? "/" : ""}</span>
            {n.note ? <span className="font-sans text-xs text-muted-foreground">— {n.note}</span> : null}
          </span>
          {n.children ? render(n.children, depth + 1) : null}
        </li>
      ))}
    </ul>
  );
  return <div className="rounded-md border bg-code px-4 py-3 font-mono text-[0.82rem]">{render(nodes, 0)}</div>;
}
export function Changelog({ entries }: { entries: { version: string; date: string; items: { type: "added" | "changed" | "fixed" | "removed"; text: string }[] }[] }) {
  const t = useT();
  const tone = { added: "success", changed: "info", fixed: "warning", removed: "danger" } as const;
  const label = { added: "Añadido", changed: "Cambiado", fixed: "Corregido", removed: "Eliminado" } as const;
  return (
    <div className="space-y-5 border-l pl-5">
      {entries.map((e) => (
        <section key={e.version} className="relative">
          <span className="absolute top-2 -left-[1.6rem] size-2.5 rounded-full border-2 border-primary bg-background" aria-hidden />
          <p className="flex flex-wrap items-baseline gap-x-3"><span className="font-mono font-semibold">{e.version}</span><span className="text-sm text-muted-foreground">{e.date}</span></p>
          <ul className="mt-2 list-none! space-y-1.5 pl-0!">
            {e.items.map((it) => (
              <li key={it.text} className="mt-0! flex items-start gap-2.5 text-[0.94rem]"><span className="shrink-0 pt-0.5"><Badge tone={tone[it.type]}>{t(label[it.type])}</Badge></span><span>{it.text}</span></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
export function SyncedTabs({ group, tabs }: { group: string; tabs: { label: string; content: ReactNode; value?: string }[] }) {
  const { tabs: state, setTab } = useProse();
  const base = useId();
  const active = tabs.find((x) => (x.value ?? x.label) === state[group]) ?? tabs[0];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + tabs.length) % tabs.length;
    const next = tabs[n];
    if (next) setTab(group, next.value ?? next.label);
    refs.current[n]?.focus();
  };
  return (
    <div className="rounded-md border">
      <div role="tablist" className="tx-scroll-x flex gap-1 border-b bg-muted/60 px-2 pt-1.5">
        {tabs.map((tb, i) => {
          const sel = tb === active;
          return (
            <button key={tb.value ?? i} ref={(el) => { refs.current[i] = el; }} role="tab" type="button" id={`${base}-t${i}`} aria-selected={sel} aria-controls={`${base}-p`} tabIndex={sel ? 0 : -1} onKeyDown={(e) => onKey(e, i)} onClick={() => setTab(group, tb.value ?? tb.label)}
              className={cn("-mb-px shrink-0 rounded-t border border-transparent px-3 py-1.5 text-sm", sel ? "border-border border-b-background bg-background font-medium" : "text-muted-foreground hover:text-foreground")}>
              {tb.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${base}-p`} aria-labelledby={active ? `${base}-t${tabs.indexOf(active)}` : undefined} tabIndex={0} className="space-y-3 p-4 text-[0.94rem]">{active?.content}</div>
    </div>
  );
}
export function Columns({ children, count = 2 }: { children: ReactNode; count?: number }) {
  return <div className={cn("grid gap-5 [&>*]:min-w-0", count === 4 ? "md:grid-cols-4" : count === 3 ? "md:grid-cols-3" : "md:grid-cols-2")}>{children}</div>;
}
export function LinkCard({ title, text, to, href, editing }: { title: ReactNode; text: ReactNode; to?: string; href?: string; editing?: boolean }) {
  const cls = "tx-plain group flex h-full flex-col gap-1 rounded-md border bg-card p-4 transition-colors hover:border-primary";
  const inner = (
    <>
      <span className="flex items-center justify-between gap-2 font-semibold">{title}<ArrowUpRight className="size-4 shrink-0 text-muted-foreground group-hover:text-link" aria-hidden /></span>
      <span className="text-sm leading-normal text-muted-foreground">{text}</span>
      {href ? <span className="mt-1 truncate font-mono text-xs text-muted-foreground">{href.replace(/^https?:\/\//, "")}</span> : null}
    </>
  );
  if (editing) return <div className={cls}>{inner}</div>;
  if (href) return <a href={href} target="_blank" rel="noreferrer" className={cls}>{inner}</a>;
  return <PageLink path={to ?? ""} className={cls}>{inner}</PageLink>;
}
export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}
export function EmbedPage({ path }: { path: string }) {
  const t = useT();
  const p = PAGES[path];
  if (!p) return null;
  return (
    <aside className="rounded-md border border-l-2 border-l-primary bg-card p-4">
      <p className="tx-label flex items-center gap-1.5"><FileText className="size-3.5" aria-hidden />{t("Página incrustada")}</p>
      <p className="mt-1.5 font-semibold">{p.title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{p.summary}</p>
      <PageLink path={path} className="mt-2 inline-block text-sm font-medium">{t("Abrir página")} →</PageLink>
    </aside>
  );
}
export function Mention({ id }: { id: string }) {
  const u = USERS[id];
  if (!u) return null;
  return <Link to="/profile/$id" params={{ id }} className="tx-plain rounded bg-tint px-1 py-0.5 font-medium text-link hover:underline">@{u.username}</Link>;
}

/* ---------- Reader tools ---------- */
export function Term({ children, def }: { children: string; def: string }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLElement>();
  return (
    <Popover onOpenChange={open => {
      if(open)setContainer(trigger.current?.closest<HTMLElement>('[role="dialog"]') ?? undefined);
    }}>
      <PopoverTrigger asChild>
        <button ref={trigger} type="button" data-wiki-glossary-trigger className="cursor-help rounded-sm underline decoration-muted-foreground decoration-dotted underline-offset-4">{children}</button>
      </PopoverTrigger>
      <PopoverContent container={container} className="w-72 text-sm">
        <p className="font-semibold">{children}</p>
        <p className="mt-1 text-muted-foreground">{def}</p>
      </PopoverContent>
    </Popover>
  );
}
export function VarInput({ name, label, fallback = "" }: { name: string; label: string; fallback?: string | undefined }) {
  const { vars, setVar } = useProse();
  const id = useId();
  const value = Object.hasOwn(vars, name) ? vars[name] : fallback;
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-sm">
      <label htmlFor={id} className="text-muted-foreground">{label}</label>
      <input id={id} value={value} onChange={(e) => setVar(name, e.target.value)} className="w-44 min-w-0 rounded border border-input bg-background px-2 py-0.5 font-mono text-[0.82rem]" />
    </span>
  );
}
export function useVars(): Record<string, string> {
  return useProse().vars;
}
export function Var({ name, fallback }: { name: string; fallback?: string | undefined }) {
  const { vars } = useProse();
  const value = Object.hasOwn(vars, name) ? vars[name] : fallback;
  return <span className="rounded bg-tint px-1 font-mono text-[0.86em] text-link">{value ?? `<${name}>`}</span>;
}
export function ReaderTasks({ id, items, editItem }: { id: string; items: string[]; editItem?: (index: number) => ReactNode }) {
  const t = useT();
  const key = `txwiki.tasks.${id}`;
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      setDone(Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : []);
    } catch {
      setDone([]);
    }
  }, [key]);
  const toggle = (it: string) => {
    const next = done.includes(it) ? done.filter((d) => d !== it) : [...done, it];
    setDone(next);
    localStorage.setItem(key, JSON.stringify(next));
  };
  return (
    <div className="rounded-md border bg-card p-4">
      <p className="tx-label mb-2">{t("Tu progreso")} · {done.length}/{items.length}</p>
      <ul className="list-none! space-y-1 pl-0!">
        {items.map((it, index) => (
          <li key={editItem ? index : it} className="mt-0!">
            <label className="flex cursor-pointer items-start gap-2.5 rounded px-1 py-1 hover:bg-accent">
              <input type="checkbox" checked={done.includes(it)} disabled={Boolean(editItem)} onChange={() => toggle(it)} className="mt-1 size-4 accent-primary" />
              <span className={cn("min-w-0 flex-1", done.includes(it) && "text-muted-foreground line-through")}>{editItem ? editItem(index) : it}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
export function CopyableBlock({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-md border bg-card p-3.5">
      <div className="min-w-0 flex-1 text-[0.94rem]">{children ?? text}</div>
      <CopyButton text={text} />
    </div>
  );
}
export function Countdown({ to, label, finishedLabel }: { to: string; label: ReactNode; finishedLabel?: string | undefined }) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const diff = Math.max(0, new Date(to).getTime() - now);
  const finished = diff === 0;
  const s = Math.floor(diff / 1000);
  const cells: [number, string][] = [[Math.floor(s / 86400), "días"], [Math.floor(s / 3600) % 24, "horas"], [Math.floor(s / 60) % 60, "min"], [s % 60, "s"]];
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-card px-4 py-3">
      <span className="text-sm font-medium">{label}</span>
      {finished ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="size-4" aria-hidden />{finishedLabel || t("Finalizado")}</span>
      ) : (
        <span role="timer" className="flex gap-3 font-mono tabular-nums">
          {cells.map(([v, l]) => (
            <span key={l} className="text-center"><span className="block text-lg leading-none font-semibold">{String(v).padStart(2, "0")}</span><span className="text-[0.65rem] text-muted-foreground uppercase">{t(l)}</span></span>
          ))}
        </span>
      )}
    </span>
  );
}
export function customHue(h: number): CSSProperties {
  return { ["--c" as string]: `oklch(0.55 0.13 ${h})` };
}
