import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, FileArchive, FileText, ImageOff, Paperclip, Play, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/prefs";
import type { Attachment } from "@/data/wiki";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";

/* Documentation illustrations drawn with theme tokens, so they follow light and dark. */
export type ArtKind = "dashboard" | "terminal" | "diagram" | "editor";
export function Art({ kind, alt, variant = "a", className }: { kind: ArtKind; alt: string; variant?: "a" | "b"; className?: string }) {
  const b = variant === "b";
  return (
    <svg viewBox="0 0 640 360" role="img" aria-label={alt} className={cn("tx-art block w-full rounded-md border bg-card", className)}>
      <rect width="640" height="360" fill="var(--card)" />
      <rect width="640" height="34" fill="var(--muted)" />
      <circle cx="18" cy="17" r="4.5" fill="var(--border-strong)" />
      <circle cx="34" cy="17" r="4.5" fill="var(--border-strong)" />
      <circle cx="50" cy="17" r="4.5" fill="var(--border-strong)" />
      <rect x="220" y="9" width="200" height="16" rx="8" fill="var(--card)" />
      {kind === "dashboard" ? (
        <g>
          <rect y="34" width="150" height="326" fill="var(--rail)" />
          {[62, 86, 110, 134, 176, 200, 224].map((y, i) => (
            <rect key={y} x="18" y={y} width={[96, 78, 110, 64, 88, 102, 70][i]} height="9" rx="4" fill={i === (b ? 4 : 1) ? "var(--primary)" : "var(--skeleton)"} />
          ))}
          <rect x="180" y="62" width={b ? 300 : 220} height="18" rx="4" fill="var(--foreground)" opacity=".85" />
          <rect x="180" y="96" width="420" height="9" rx="4" fill="var(--skeleton)" />
          <rect x="180" y="114" width="380" height="9" rx="4" fill="var(--skeleton)" />
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <rect x={180 + i * 144} y="150" width="132" height="78" rx="6" fill="none" stroke={b && i === 0 ? "var(--primary)" : "var(--border)"} strokeWidth={b && i === 0 ? 2 : 1} />
              <rect x={194 + i * 144} y="166" width="60" height="8" rx="4" fill="var(--skeleton)" />
              <rect x={194 + i * 144} y="186" width={[70, 44, 56][i]} height="20" rx="4" fill={b ? "var(--primary)" : "var(--border-strong)"} opacity={b ? 0.9 : 1} />
            </g>
          ))}
          <polyline points={b ? "180,330 240,300 300,312 360,270 420,282 480,250 540,258 600,236" : "180,330 240,318 300,322 360,300 420,306 480,290 540,296 600,284"} fill="none" stroke="var(--primary)" strokeWidth="2.5" />
          <line x1="180" y1="340" x2="600" y2="340" stroke="var(--border)" />
        </g>
      ) : null}
      {kind === "terminal" ? (
        <g fontFamily="var(--font-mono)" fontSize="15">
          <rect y="34" width="640" height="326" fill="var(--code-bg)" />
          <text x="24" y="76" fill="var(--syn-comment)"># {b ? "después de actualizar" : "antes de actualizar"}</text>
          <text x="24" y="106" fill="var(--foreground)">$ php txwiki version</text>
          <text x="24" y="136" fill="var(--syn-string)">TxWiki {b ? "3.4.1" : "3.3.0"} (build {b ? "2026-11-30" : "2026-08-12"})</text>
          <text x="24" y="176" fill="var(--foreground)">$ php txwiki doctor</text>
          <text x="24" y="206" fill="var(--syn-string)">✓ PHP 8.3 · ✓ intl · ✓ mbstring</text>
          <text x="24" y="236" fill={b ? "var(--syn-string)" : "var(--syn-number)"}>{b ? "✓ storage/ escribible" : "! storage/ sin permisos de escritura"}</text>
          <rect x="24" y="258" width="10" height="18" fill="var(--foreground)" />
        </g>
      ) : null}
      {kind === "diagram" ? (
        <g fontFamily="var(--font-sans)" fontSize="14" textAnchor="middle">
          {[
            [60, 150, "Lector"],
            [250, 80, "Wiki pública"],
            [250, 220, "API REST"],
            [460, 150, "Base de datos"],
          ].map(([x, y, label]) => (
            <g key={String(label)}>
              <rect x={Number(x)} y={Number(y)} width="130" height="56" rx="6" fill="var(--card)" stroke={label === "Wiki pública" ? "var(--primary)" : "var(--border-strong)"} strokeWidth="1.5" />
              <text x={Number(x) + 65} y={Number(y) + 33} fill="var(--foreground)">{label}</text>
            </g>
          ))}
          <g stroke="var(--muted-foreground)" strokeWidth="1.5" fill="none">
            <path d="M190 168 L250 118" /><path d="M190 188 L250 238" /><path d="M380 108 L460 168" /><path d="M380 248 L460 188" />
          </g>
        </g>
      ) : null}
      {kind === "editor" ? (
        <g>
          <rect y="34" width="640" height="36" fill="var(--rail)" />
          {Array.from({ length: 14 }, (_, i) => (
            <rect key={i} x={16 + i * 30} y="44" width="18" height="16" rx="3" fill={i === (b ? 5 : 2) ? "var(--primary)" : "var(--skeleton)"} />
          ))}
          <rect x="40" y="98" width="260" height="18" rx="4" fill="var(--foreground)" opacity=".85" />
          {[136, 156, 176, 216, 236].map((y, i) => (
            <rect key={y} x="40" y={y} width={[540, 500, 420, 520, 300][i]} height="9" rx="4" fill="var(--skeleton)" />
          ))}
          <rect x="40" y="270" width="560" height="58" rx="6" fill="var(--tint)" stroke="var(--primary)" strokeOpacity=".4" />
          <rect x="58" y="286" width="140" height="9" rx="4" fill="var(--primary)" />
          <rect x="58" y="306" width="360" height="8" rx="4" fill="var(--skeleton)" />
        </g>
      ) : null}
    </svg>
  );
}

export function Figure({ kind, alt, caption, inline, variant }: { kind: ArtKind; alt: string; caption?: string; inline?: boolean; variant?: "a" | "b" }) {
  if (inline) return <span className="inline-block w-28 align-middle"><Art kind={kind} alt={alt} {...(variant ? { variant } : {})} className="rounded" /></span>;
  return (
    <figure>
      <Art kind={kind} alt={alt} {...(variant ? { variant } : {})} />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

export type GalleryItem = { src?:string; kind: ArtKind; alt: string; caption: string; variant?: "a" | "b" };
function Lightbox({ items, index, onIndex }: { items: GalleryItem[]; index: number | null; onIndex: (i: number | null) => void }) {
  const t = useT();
  const it = index === null ? undefined : items[index];
  const go = (d: number) => index !== null && onIndex((index + d + items.length) % items.length);
  return (
    <Dialog open={index !== null} onOpenChange={(o) => !o && onIndex(null)}>
      <DialogContent className="max-w-4xl gap-3 p-4" onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }}>
        <DialogTitle className="pr-8 text-sm font-medium">{it?.caption}</DialogTitle>
        <DialogDescription className="sr-only">{it?.alt}</DialogDescription>
        {it ? <GalleryImage image={it}/> : null}
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <button type="button" onClick={() => go(-1)} className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-accent"><ChevronLeft className="size-4" aria-hidden />{t("Anterior")}</button>
          <span className="font-mono text-xs">{(index ?? 0) + 1} / {items.length}</span>
          <button type="button" onClick={() => go(1)} className="inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-accent">{t("Siguiente")}<ChevronRight className="size-4" aria-hidden /></button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
function GalleryImage({image}:{image:GalleryItem}) {
  return image.src?<img src={image.src} alt={image.alt} className="m-0! w-full rounded-md object-contain" loading="lazy"/>:
    <Art kind={image.kind} alt={image.alt} {...(image.variant?{variant:image.variant}:{})}/>;
}
export function Gallery({ items, mode = "grid" }: { items: GalleryItem[]; mode?: "grid" | "carousel" }) {
  const t = useT();
  const [view, setView] = useState<number | null>(null);
  const [cur, setCur] = useState(0);
  const thumb = (it: GalleryItem, i: number) => (
    <button key={i} type="button" onClick={() => setView(i)} aria-label={`${t("Ampliar imagen")}: ${it.caption}`} className="block w-full rounded-md text-left">
      <GalleryImage image={it}/>
      <span className="mt-1.5 block text-xs text-muted-foreground">{it.caption}</span>
    </button>
  );
  const current = items[cur];
  return (
    <div>
      {mode === "grid" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{items.map(thumb)}</div>
      ) : (
        <div aria-roledescription="carousel" aria-label={t("Carrusel de imágenes")}>
          {current ? thumb(current, cur) : null}
          <div className="mt-2 flex items-center justify-center gap-3">
            <button type="button" onClick={() => setCur((c) => (c - 1 + items.length) % items.length)} aria-label={t("Anterior")} className="flex size-7 items-center justify-center rounded-md border bg-card hover:bg-accent"><ChevronLeft className="size-4" aria-hidden /></button>
            <span className="flex gap-1.5">
              {items.map((_, i) => (
                <button key={i} type="button" onClick={() => setCur(i)} aria-label={`${t("Imagen")} ${i + 1}`} aria-current={i === cur} className={cn("size-2 rounded-full", i === cur ? "bg-primary" : "bg-border-strong")} />
              ))}
            </span>
            <button type="button" onClick={() => setCur((c) => (c + 1) % items.length)} aria-label={t("Siguiente")} className="flex size-7 items-center justify-center rounded-md border bg-card hover:bg-accent"><ChevronRight className="size-4" aria-hidden /></button>
          </div>
        </div>
      )}
      <Lightbox items={items} index={view} onIndex={setView} />
    </div>
  );
}

export function Compare({kind,altBefore,altAfter,before,after}:{kind:ArtKind;altBefore:string;altAfter:string;before?:string;after?:string}) {
  const t = useT();
  const [pos, setPos] = useState(50);
  return (
    <figure>
      <div className="relative overflow-hidden rounded-md">
        <GalleryImage image={{kind,alt:altAfter,caption:"",variant:"b",...(after?{src:after}:{})}}/>
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <GalleryImage image={{kind,alt:altBefore,caption:"",variant:"a",...(before?{src:before}:{})}}/>
        </div>
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary" style={{ left: `${pos}%` }} aria-hidden>
          <span className="absolute top-1/2 left-1/2 flex size-7 -translate-1/2 items-center justify-center rounded-full border-2 border-primary bg-card text-primary"><ChevronsLR /></span>
        </div>
        <span className="pointer-events-none absolute top-11 left-2 rounded bg-foreground/80 px-1.5 py-0.5 text-xs text-background">{t("Antes")}</span>
        <span className="pointer-events-none absolute top-11 right-2 rounded bg-foreground/80 px-1.5 py-0.5 text-xs text-background">{t("Después")}</span>
        <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label={t("Posición del comparador antes y después")} className="absolute inset-0 size-full cursor-ew-resize opacity-0" />
      </div>
      <figcaption>{t("Arrastra o usa las flechas para comparar.")}</figcaption>
    </figure>
  );
}
const ChevronsLR = () => (
  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m6 4-3 4 3 4M10 4l3 4-3 4" /></svg>
);

export function Hotspots({kind,alt,points,src,editing=false}:{kind:ArtKind;alt:string;src?:string;editing?:boolean;points: { x: number; y: number; title: string; text: string; sourceIndex?: number }[] }) {
  const marker = "absolute flex size-7 -translate-1/2 items-center justify-center rounded-full border-2 border-background bg-primary font-mono text-xs font-semibold text-primary-foreground shadow-sm";
  return (
    <div className="relative">
      <GalleryImage image={{kind,alt,caption:"",...(src?{src}:{})}}/>
      {points.map((p, i) => editing ? <button type="button" key={i} data-editor-hotspot={p.sourceIndex}
        aria-label={`${i + 1}. ${p.title}`} style={{left:`${p.x}%`,top:`${p.y}%`}} className={marker}>{i + 1}</button> : (
        <Popover key={i}>
          <PopoverTrigger asChild>
            <button type="button" aria-label={`${i + 1}. ${p.title}`} style={{ left: `${p.x}%`, top: `${p.y}%` }} className={marker}>
              {i + 1}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-64 text-sm">
            <p className="font-semibold">{p.title}</p>
            <p className="mt-1 text-muted-foreground">{p.text}</p>
          </PopoverContent>
        </Popover>
      ))}
    </div>
  );
}

export function Attachments({ items }: { items: Attachment[] }) {
  const t = useT();
  return (
    <ul className="list-none! divide-y rounded-md border bg-card pl-0!">
      {items.map((a) => (
        <li key={a.name} className="mt-0! grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2.5">
          <span className="flex min-w-0 items-center gap-2.5">
            {a.kind === "zip" ? <FileArchive className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : a.kind === "pdf" ? <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
            <span className="min-w-0"><span className="block truncate font-mono text-[0.82rem]">{a.name}</span><span className="block text-xs text-muted-foreground">{a.size}</span></span>
          </span>
          {a.url&&/^\/attachments\/[a-f0-9]{32}$/.test(a.url)?<a href={a.url} download aria-label={`${t("Descargar")} ${a.name}`} className="flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="size-4" aria-hidden/></a>:null}
        </li>
      ))}
    </ul>
  );
}

export function MediaUnavailable({ label, onRetry }: { label?: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div role="status" className="flex aspect-video flex-col items-center justify-center gap-2 rounded-md border border-dashed bg-muted/40 px-4 text-center text-sm text-muted-foreground">
      <ImageOff className="size-6" aria-hidden />
      <p>{label ?? t("Este medio no está disponible.")}</p>
      {onRetry ? <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"><RotateCw className="size-3.5" aria-hidden />{t("Reintentar")}</button> : null}
    </div>
  );
}
export function VideoBlock({ title, duration }: { title: string; duration: string }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  if (failed) return <MediaUnavailable label={t("No se pudo cargar el vídeo.")} onRetry={() => setFailed(false)} />;
  return (
    <figure>
      <div className="relative overflow-hidden rounded-md border">
        <Art kind="editor" alt={title} className="rounded-none border-0" />
        <div className="absolute inset-0 bg-foreground/25" aria-hidden />
        <button type="button" onClick={() => setFailed(true)} aria-label={`${t("Reproducir vídeo")}: ${title}`} className="absolute top-1/2 left-1/2 flex size-14 -translate-1/2 items-center justify-center rounded-full bg-background text-foreground shadow-md">
          <Play className="size-6 translate-x-0.5" aria-hidden />
        </button>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-foreground/75 px-3 py-2 font-mono text-xs text-background">
          <span>0:00</span><span className="h-1 flex-1 rounded-full bg-background/30" /><span>{duration}</span>
        </div>
      </div>
      <figcaption>{title}</figcaption>
    </figure>
  );
}
export function IframeBlock({ title, children }: { title: string; children?: ReactNode }) {
  const doc = `<html><body style="margin:0;font:15px system-ui;display:grid;place-items:center;height:100vh;background:#f4f4f4;color:#333"><div style="text-align:center"><strong>status.txwiki.example</strong><p>Todos los sistemas operativos · 99,98 %</p></div></body></html>`;
  return (
    <figure>
      <div className="aspect-video overflow-hidden rounded-md border">
        <iframe title={title} srcDoc={doc} sandbox="" loading="lazy" className="size-full" />
      </div>
      <figcaption>{children ?? title}</figcaption>
    </figure>
  );
}
