import React, { useEffect, useRef } from "react";
import { BookOpen, ChevronDown, X, Info, AlertTriangle } from "lucide-react";
import { Button } from "./Button";
import { useClient, safeImage } from "./client";
export { Button };
export function ContentIcon({ value, fallback = <BookOpen size={16} /> }: { value?: unknown; fallback?: React.ReactNode }) {
  if (value === 'none') return null;
  if (typeof value !== 'string' || !value.trim()) return fallback;
  if (/^fa-[a-z0-9-]+$/.test(value)) return <i className={`fa-solid ${value}`} aria-hidden="true" />;
  if (/^(?:fa[srb]?|fa-(?:solid|regular|brands))\s+fa-[a-z0-9-]+$/.test(value)) return <i className={value} aria-hidden="true" />;
  if (/^\/(?:media|images|theme-assets)\/[a-zA-Z0-9/_.,%-]+$/.test(value)) return <img className="content-icon" src={safeImage(value)} alt="" />;
  return fallback;
}
export function Avatar({
  name = "",
  src = "",
  size = "",
}: {
  name?: string;
  src?: string;
  size?: string;
}) {
  const [failed, setFailed] = React.useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <span className={`avatar ${size}`} aria-label={name}>
      {src && !failed ? (
        <img src={safeImage(src)} alt="" onError={() => setFailed(true)} />
      ) : name ? (
        name.slice(0, 2).toUpperCase()
      ) : (
        <BookOpen size={22} />
      )}
    </span>
  );
}
export const Badge = ({ children }: { children: React.ReactNode }) => (
  <span className="badge">{children}</span>
);
export function RoleBadge({ role, label }: { role: string; label?: string }) {
  const { t } = useClient();
  const defaults: Record<string,string> = { administrator: 'Administrator', user: 'User', author: 'Author', editor: 'Editor', moderator: 'Moderator', reader: 'Reader' };
  const name = Object.hasOwn(defaults, role) ? defaults[role] : undefined;
  return <Badge>{name && (!label || label === role || label === name) ? t(name) : label || role}</Badge>;
}
export function Section({
  title,
  description,
  children,
  id,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section className="form-section" id={id}>
      <h2>{title}</h2>
      {description && <p className="section-description">{description}</p>}
      {children}
    </section>
  );
}
export function Field({
  label,
  help,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  help?: string;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input {...props} />
      {help && <small>{help}</small>}
    </label>
  );
}
export function Switch({
  label,
  help,
  checked,
  onChange,
  name,
  disabled,
}: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
  disabled?: boolean;
}) {
  return (
    <label className="switch-row">
      <input
        type="checkbox"
        className="static-switch"
        role="switch"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
      />
      <span className="switch-copy">
        {label}
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}
export function Callout({
  title,
  children,
  error = false,
}: {
  title: string;
  children?: React.ReactNode;
  error?: boolean;
}) {
  const Icon = error ? AlertTriangle : Info;
  return (
    <div
      className={`callout ${error ? "error" : "info"}`}
      role={error ? "alert" : undefined}
    >
      <Icon />
      <div>
        <strong>{title}</strong>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}
export function Empty({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <BookOpen size={22} />
      </div>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
    </div>
  );
}
export function Loading() {
  const client = useClient();
  return (
    <div className="py-3" role="status" aria-label={client?.t("Loading") || "Loading"}>
      <div className="skeleton short" />
      <div className="skeleton heading" />
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton short" />
    </div>
  );
}
export function Footer() {
  const { config, t } = useClient();
  const elapsed = useRef((performance.now() / 1000).toFixed(2));
  return (
    <footer className="page-footer">
      <span>
        © {new Date().getFullYear()} {config.site?.name || "TxWiki"}
      </span>
      <span>
        {t("Site loaded in")} {elapsed.current}s
      </span>
      {config.site?.sidebarLabel && <span>{config.site.sidebarLabel}</span>}
    </footer>
  );
}
export function Pagination({
  page,
  total,
  perPage = 10,
  onPage,
}: {
  page: number;
  total: number;
  perPage?: number;
  onPage: (page: number) => void;
}) {
  const { t } = useClient();
  const pages = Math.max(1, Math.ceil(total / perPage));
  return pages <= 1 ? null : (
    <nav className="pagination" aria-label={t("Pagination")}>
      <span>
        {t("Page")} {page} {t("of")} {pages}
      </span>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          {t("Previous")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          {t("Next")} <ChevronDown className="-rotate-90" />
        </Button>
      </div>
    </nav>
  );
}
export function Modal({
  title,
  id,
  onClose,
  children,
}: {
  title: string;
  id?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useClient();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.showModal();
    ref.current?.querySelector<HTMLInputElement>('input:not([type=hidden]),textarea')?.focus();
    return () => {
      ref.current?.close();
      previous?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      id={id}
      className="modal design-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("Close dialog")}
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
