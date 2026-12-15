import { useQuery } from "@tanstack/react-query";
import { wikiConfigQuery } from "@/data/live-wiki";
import { forwardRef, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, Check, Copy, Eye, EyeOff, Inbox, Languages, Loader2, Lock, Moon, RotateCw, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePrefs, useT } from "@/lib/prefs";
import { LANGS } from "@/lib/i18n";
import { SITE } from "@/data/site";
import { initials, type User } from "@/data/users";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/* ---------- Brand ---------- */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7 shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="6" className="fill-primary" />
      <path d="M7 9h11v3.2h-3.8V23h-3.4V12.2H7z" className="fill-primary-foreground" />
      <path d="m17.2 14.5 3 3.1 3-3.1h3.6l-4.8 4.6 4.9 4.9h-3.7l-3-3.2-3.1 3.2h-3.6l4.9-4.9-4.8-4.6z" className="fill-primary-foreground" opacity=".78" />
    </svg>
  );
}
export function Brand({ className }: { className?: string }) {
  const { data } = useQuery(wikiConfigQuery);
  const {theme}=usePrefs();
  const site=data?.site;
  const source=(theme==="dark"?site?.appearance?.logoDark:site?.appearance?.logoLight)||site?.logo;
  const logo=source&&/^\/media\/[A-Za-z0-9_-]+\.(?:png|jpg|gif|webp)$/.test(source)?source:"";
  return (
    <Link to="/" className={cn("flex min-w-0 items-center gap-2.5 rounded-sm", className)}>
      {logo?<img className="size-7 shrink-0 object-contain" src={logo} alt=""/>:<LogoMark/>}
      <span className="truncate text-[0.95rem] font-semibold tracking-tight">{data?.site?.name || "TxWiki"}</span>
    </Link>
  );
}

/* ---------- Avatars ---------- */
export function UserAvatar({ user, size = 32, className, hidePhoto }: { user: Pick<User, "name" | "photo" | "avatar">; size?: number; className?: string; hidePhoto?: boolean }) {
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.38) };
  if (user.avatar && !hidePhoto) return <img src={user.avatar} alt="" style={style} className={cn("shrink-0 rounded-full border object-cover",className)} />;
  if (user.photo === undefined || hidePhoto) {
    return (
      <span style={style} aria-hidden className={cn("inline-flex shrink-0 items-center justify-center rounded-full border bg-muted font-medium text-muted-foreground select-none", className)}>
        {initials(user.name)}
      </span>
    );
  }
  const h = user.photo;
  return (
    <svg viewBox="0 0 40 40" style={style} aria-hidden className={cn("shrink-0 rounded-full", className)}>
      <rect width="40" height="40" fill={`oklch(0.82 0.06 ${h})`} />
      <ellipse cx="20" cy="41" rx="15" ry="11" fill={`oklch(0.42 0.08 ${(h + 40) % 360})`} />
      <rect x="17" y="24" width="6" height="7" fill={`oklch(0.74 0.06 ${50 + (h % 30)})`} />
      <circle cx="20" cy="18.5" r="7.5" fill={`oklch(0.8 0.06 ${50 + (h % 30)})`} />
      <path d="M12 18c-.6-6 3.2-9.5 8-9.5s8.6 3.5 8 9.5c-1.7-3.2-4.2-4.6-8-4.6s-6.3 1.4-8 4.6z" fill={`oklch(0.3 0.04 ${(h + 200) % 360})`} />
    </svg>
  );
}

/** Whole pill is one link to the public profile. */
export function AuthorPill({ user, className }: { user: Pick<User, "id" | "name" | "username">; className?: string }) {
  return (
    <Link
      to="/profile/$id"
      params={{ id: user.id }}
      className={cn("tx-plain inline-flex max-w-full items-center gap-2 rounded-full border bg-card py-1 pr-3 pl-1 text-sm font-medium transition-colors hover:border-border-strong hover:bg-accent", className)}
    >
      <UserAvatar user={user} size={24} />
      <span className="truncate">{user.name}</span>
    </Link>
  );
}

/* ---------- Links to wiki pages by content path ---------- */
type PL = { path: string; className?: string; children: ReactNode; onClick?: () => void; current?: boolean; title?: string };
export function PageLink({ path, className, children, onClick, current, title }: PL) {
  const common = { className, onClick, title, ...(current ? { "aria-current": "page" as const } : {}) };
  if (path === "") return <Link to="/" {...common}>{children}</Link>;
  if (path === "espacios") return <Link to="/spaces" {...common}>{children}</Link>;
  const [space = "", page] = path.split("/");
  if (page) return <Link to="/$space/$page" params={{ space, page }} {...common}>{children}</Link>;
  return <Link to="/$space" params={{ space }} {...common}>{children}</Link>;
}

/* ---------- Scroll region with bars visible only while scrolling ---------- */
export const ScrollRegion = forwardRef<HTMLDivElement, ComponentProps<"div">>(function ScrollRegion({ className, ...rest }, ref) {
  const timer = useRef<number | undefined>(undefined);
  return (
    <div
      ref={ref}
      className={cn("tx-scroll", className)}
      onScroll={(e) => {
        const el = e.currentTarget;
        el.dataset["scrolling"] = "true";
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          el.dataset["scrolling"] = "false";
        }, 800);
      }}
      {...rest}
    />
  );
});

/* ---------- Copy ---------- */
export function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(id);
  }, [copied]);
  return [
    copied,
    (text) => {
      void navigator.clipboard?.writeText(text).catch(() => undefined);
      setCopied(true);
    },
  ];
}
export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const t = useT();
  const [copied, copy] = useCopied();
  return (
    <button
      type="button"
      onClick={() => copy(text)}
      aria-label={copied ? t("Copiado") : (label ?? t("Copiar"))}
      className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground transition-colors hover:text-foreground", copied && "border-success text-success", className)}
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      <span className="sr-only" aria-live="polite">{copied ? t("Copiado") : ""}</span>
    </button>
  );
}

/* ---------- Shared state views ---------- */
function StateFrame({ icon, title, text, children, tone }: { icon: ReactNode; title: string; text?: string; children?: ReactNode; tone?: "danger" }) {
  return (
    <div role={tone ? "alert" : "status"} className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center">
      <span className={cn("flex size-10 items-center justify-center rounded-full border bg-muted text-muted-foreground", tone === "danger" && "border-danger/40 bg-danger-soft text-danger")}>{icon}</span>
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        {text ? <p className="mx-auto max-w-sm text-sm text-muted-foreground">{text}</p> : null}
      </div>
      {children}
    </div>
  );
}
export function EmptyState({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return <StateFrame icon={<Inbox className="size-5" aria-hidden />} title={title} {...(text ? { text } : {})}>{children}</StateFrame>;
}
export function ErrorState({ title, text }: { title?: string; text?: string }) {
  const t = useT();
  return (
    <StateFrame tone="danger" icon={<AlertCircle className="size-5" aria-hidden />} title={title ?? t("No se pudo cargar el contenido")} text={text ?? t("Ha ocurrido un error al cargar esta vista. Vuelve a intentarlo.")}>
      <Button asChild size="sm" variant="outline">
        <Link to="." search={{}}><RotateCw aria-hidden />{t("Reintentar")}</Link>
      </Button>
    </StateFrame>
  );
}
export function RestrictedState({ title, text }: { title?: string; text?: string }) {
  const t = useT();
  const { me } = usePrefs();
  return (
    <StateFrame icon={<Lock className="size-5" aria-hidden />} title={title ?? t("Acceso restringido")} text={text ?? t("No tienes permiso para ver este contenido.")}>
      {!me ? (
        <Button asChild size="sm"><Link to="/login">{t("Iniciar sesión")}</Link></Button>
      ) : null}
    </StateFrame>
  );
}
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin", className)} aria-hidden />;
}

/* ---------- Form fields ---------- */
type TF = ComponentProps<typeof Input> & { label: string; error?: string | undefined; hint?: string | undefined; wrapClass?: string };
export function TextField({ label, error, hint, wrapClass, className, id, ...rest }: TF) {
  const auto = useId();
  const fid = id ?? auto;
  const desc = error ? `${fid}-e` : hint ? `${fid}-h` : undefined;
  return (
    <div className={cn("space-y-1.5", wrapClass)}>
      <Label htmlFor={fid}>{label}</Label>
      <Input id={fid} aria-invalid={error ? true : undefined} aria-describedby={desc} className={cn("bg-card", error && "border-danger", className)} {...rest} />
      {error ? <p id={`${fid}-e`} role="alert" className="flex items-start gap-1.5 text-xs text-danger"><AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />{error}</p> : hint ? <p id={`${fid}-h`} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
export function PasswordField({ label, error, hint, wrapClass, className, id, ...rest }: TF) {
  const t = useT();
  const auto = useId();
  const fid = id ?? auto;
  const [show, setShow] = useState(false);
  const desc = error ? `${fid}-e` : hint ? `${fid}-h` : undefined;
  return (
    <div className={cn("space-y-1.5", wrapClass)}>
      <Label htmlFor={fid}>{label}</Label>
      <div className="relative">
        <Input id={fid} type={show ? "text" : "password"} aria-invalid={error ? true : undefined} aria-describedby={desc} className={cn("bg-card pr-10", error && "border-danger", className)} {...rest} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? t("Ocultar contraseña") : t("Mostrar contraseña")} aria-pressed={show} className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
          {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        </button>
      </div>
      {error ? <p id={`${fid}-e`} role="alert" className="flex items-start gap-1.5 text-xs text-danger"><AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />{error}</p> : hint ? <p id={`${fid}-h`} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/* ---------- Current-password confirmation dialog ---------- */
export function PasswordDialog({ open, onOpenChange, title, description, confirmLabel, destructive, onConfirm }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; confirmLabel?: string; destructive?: boolean; onConfirm: (password: string) => void | Promise<void>;
}) {
  const t = useT();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  useEffect(() => {
    if (open) {
      setPw("");
      setBusy(false);
      setError(undefined);
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pw || busy) return;
            setBusy(true);
            setError(undefined);
            void Promise.resolve().then(() => onConfirm(pw)).then(() => {
              setPw("");
              onOpenChange(false);
            }).catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
              .finally(() => setBusy(false));
          }}
        >
          <PasswordField wrapClass="my-3 max-w-xs" label={t("Ingresa tu contraseña actual")} value={pw} onChange={(e) => setPw(e.target.value)} error={error} autoComplete="off" autoFocus />
          <DialogFooter className="mt-5 gap-2 sm:space-x-0">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>{t("Cancelar")}</Button>
            <Button type="submit" size="sm" variant={destructive ? "destructive" : "default"} disabled={!pw || busy}>
              {busy ? <Spinner /> : null}
              {confirmLabel ?? t("Confirmar")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Language + theme ---------- */
export function LangMenu({ compact }: { compact?: boolean }) {
  const { lang, setLang, t } = usePrefs();
  const current = LANGS.find((l) => l.code === lang);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1.5 px-2 font-normal" aria-label={`${t("Idioma")}: ${current?.name ?? ""}`}>
          <Languages aria-hidden />
          <span className={cn(compact ? "sr-only" : "hidden xl:inline")}>{current?.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLang(v as typeof lang)}>
          {LANGS.map((l) => (
            <DropdownMenuRadioItem key={l.code} value={l.code} lang={l.code}>{l.name}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export function ThemeToggle() {
  const { theme, setTheme, t } = usePrefs();
  const dark = theme === "dark";
  return (
    <Button variant="ghost" size="icon" className="size-8" onClick={() => setTheme(dark ? "light" : "dark")} aria-label={dark ? t("Cambiar a tema claro") : t("Cambiar a tema oscuro")}>
      {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </Button>
  );
}

export function RoleBadge({ role }: { role: string }) {
  const t = useT();
  return <span className="inline-flex items-center rounded-full border border-primary/30 bg-tint px-2 py-0.5 text-xs font-medium text-link">{t(role)}</span>;
}
export function Pill({ children, tone }: { children: ReactNode; tone?: "success" | "warning" | "danger" | "info" | "muted" }) {
  const tones = {
    success: "border-success/30 bg-success-soft text-success",
    warning: "border-warning/30 bg-warning-soft text-warning",
    danger: "border-danger/30 bg-danger-soft text-danger",
    info: "border-info/30 bg-info-soft text-info",
    muted: "bg-muted text-muted-foreground",
  };
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone ?? "muted"])}>{children}</span>;
}
