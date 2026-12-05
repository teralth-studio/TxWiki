import { type ReactNode, type ComponentType } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Info,
  CheckCircle2,
  AlertTriangle,
  CircleAlert,
  BookOpen,
  X,
} from "lucide-react";
import { Button } from "../shared/Button";
export { Button };
export type Surface = "wiki" | "profile" | "settings";
export type Theme = "light" | "dark";
export function Avatar({
  name = "Alex Morgan",
  size = "",
  neutral = false,
}: {
  name?: string;
  size?: string;
  neutral?: boolean;
}) {
  return (
    <span className={`avatar ${size}`} aria-label={neutral ? "Default avatar" : name}>
      {neutral ? (
        <BookOpen size={22} />
      ) : (
        name
          .split(" ")
          .slice(0, 2)
          .map((n) => n[0])
          .join("")
      )}
    </span>
  );
}
export function Badge({ children }: { children: ReactNode }) {
  return <span className="badge">{children}</span>;
}
export function IconButton({
  icon: Icon,
  label,
  onClick,
  className = "",
}: {
  icon: ComponentType<{ size?: number }>;
  label: string;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={className}
    >
      <Icon size={17} />
    </Button>
  );
}
export function Field({
  label,
  value,
  help,
  type = "text",
}: {
  label: string;
  value: string;
  help?: string;
  type?: string;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input readOnly type={type} value={value} />
      {help && <small>{help}</small>}
    </label>
  );
}
export function SelectSample({
  label,
  value,
  options,
}: {
  label: string;
  value: string;
  options?: string[];
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={() => {}} aria-readonly="true">
        {(options ?? [value]).map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
export function SwitchSample({
  label,
  checked = true,
  help,
}: {
  label: string;
  checked?: boolean;
  help?: string;
}) {
  return (
    <label className="switch-row">
      <Button
        variant="ghost"
        className={`static-switch ${checked ? "on" : ""}`}
        role="switch"
        aria-checked={checked}
        aria-readonly="true"
        aria-label={label}
        title="Visual sample"
      />
      <span className="switch-copy">
        {label}
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}
export function Callout({
  kind = "info",
  title,
  children,
}: {
  kind?: "info" | "success" | "warning" | "error";
  title: string;
  children?: ReactNode;
}) {
  const Icon =
    kind === "success"
      ? CheckCircle2
      : kind === "warning"
        ? AlertTriangle
        : kind === "error"
          ? CircleAlert
          : Info;
  return (
    <div className={`callout ${kind}`}>
      <Icon />
      <div>
        <strong>{title}</strong>
        {children && <p>{children}</p>}
      </div>
    </div>
  );
}
export function EmptyState({
  title,
  description,
  icon: Icon = BookOpen,
}: {
  title: string;
  description: string;
  icon?: ComponentType<{ size?: number }>;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={22} />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}
export function SkeletonSample() {
  return (
    <div aria-label="Loading sample" className="py-3">
      <div className="skeleton short" />
      <div className="skeleton heading" />
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton short" />
      <div className="skeleton block" />
      <div className="skeleton heading" />
      <div className="skeleton" />
      <div className="skeleton short" />
    </div>
  );
}
export function Footer() {
  return (
    <footer className="page-footer">
      <span>© 2026 TxWiki</span>
      <span>Site loaded in 0.00s</span>
    </footer>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <IconButton icon={X} label="Close dialog" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}
export function ViewProfileButton({ onClick }: { onClick?: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      View profile <ArrowUpRight size={14} />
    </Button>
  );
}
export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="form-section">
      <h2>{title}</h2>
      {description && <p className="section-description">{description}</p>}
      {children}
    </section>
  );
}
export function PaginationSample() {
  return (
    <div className="pagination">
      <span>Page 1 of 2</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled>
          Previous
        </Button>
        <Button variant="outline" size="sm">
          Next <ChevronDown className="-rotate-90" />
        </Button>
      </div>
    </div>
  );
}
