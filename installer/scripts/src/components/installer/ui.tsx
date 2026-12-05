import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Link } from "@/router";
import { ArrowLeft, CircleAlert, CircleCheck, Eye, EyeOff, Info, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useInstaller } from "@/installer/context";
import type { ErrKey, MysqlConn, MysqlField } from "@/installer/validation";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <path d="M8 9h16v4h-6v11h-4V13H8z" className="fill-primary-foreground" />
    </svg>
  );
}

/** Link to the welcome page (0) or a numbered step. */
export function StepLink({
  step,
  children,
  ...rest
}: { step: number; children: ReactNode } & Pick<
  ComponentProps<"a">,
  "className" | "aria-current" | "aria-disabled" | "tabIndex" | "onClick"
>) {
  if (step <= 0) {
    return (
      <Link to="/installer" {...rest}>
        {children}
      </Link>
    );
  }
  return (
    <Link to="/installer/$step" params={{ step: String(step) }} {...rest}>
      {children}
    </Link>
  );
}

export function StepCard({
  eyebrow,
  title,
  description,
  children,
  footer,
  onSubmit,
}: {
  eyebrow?: string | undefined;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  footer?: ReactNode;
  onSubmit?: (() => void) | undefined;
}) {
  const body = (
    <>
      <header className="border-b px-5 py-5 sm:px-8 sm:py-6">
        {eyebrow ? (
          <p className="mb-1.5 text-xs font-medium uppercase tracking-widest text-muted-foreground">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </header>
      <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-7">{children}</div>
      {footer ? (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/40 px-5 py-4 sm:px-8">
          {footer}
        </footer>
      ) : null}
    </>
  );
  const className = "overflow-hidden rounded-xl border bg-card";
  if (onSubmit) {
    return (
      <form
        noValidate
        className={className}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {body}
      </form>
    );
  }
  return <section className={className}>{body}</section>;
}

export function BackButton({ to }: { to: number }) {
  const { t } = useInstaller();
  return (
    <Button asChild variant="outline" className="h-11 px-4">
      <StepLink step={to}>
        <ArrowLeft />
        {t.common.back}
      </StepLink>
    </Button>
  );
}

interface TextFieldProps extends Omit<ComponentProps<"input">, "onChange" | "value" | "id"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  hint?: ReactNode;
  optional?: boolean;
  mono?: boolean;
  trailing?: ReactNode;
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  optional,
  mono,
  trailing,
  className,
  ...rest
}: TextFieldProps) {
  const { t } = useInstaller();
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 flex items-baseline gap-2 text-sm font-medium">
        <span>{label}</span>{" "}
        {optional ? (
          <span className="text-xs font-normal text-muted-foreground">({t.common.optional})</span>
        ) : null}
      </label>
      <div className="relative">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(
            "h-11 bg-background/60",
            mono && "font-mono",
            trailing && "pr-12",
            error && "border-destructive",
          )}
          {...rest}
        />
        {trailing ? <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div> : null}
      </div>
      {hint ? (
        <p id={hintId} className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="mt-1.5 flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export function PasswordField({
  visible: controlled,
  onVisibleChange,
  ...props
}: Omit<TextFieldProps, "type" | "trailing"> & {
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
}) {
  const { t } = useInstaller();
  const [inner, setInner] = useState(false);
  const visible = controlled ?? inner;
  const toggle = () => {
    setInner(!visible);
    onVisibleChange?.(!visible);
  };
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      spellCheck={false}
      autoCapitalize="off"
      mono={visible}
      trailing={
        <button
          type="button"
          onClick={toggle}
          aria-pressed={visible}
          aria-label={`${visible ? t.common.hide : t.common.show}: ${props.label}`}
          className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      }
    />
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 rounded-lg border bg-background/40 px-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium">
          {label}
        </label>
        {description ? (
          <p id={`${id}-desc`} className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-describedby={description ? `${id}-desc` : undefined}
        className="h-6 w-11 [&>span]:size-5 [&>span]:data-[state=checked]:translate-x-5"
      />
    </div>
  );
}

export function ChoiceGroup<T extends string>({
  legend,
  value,
  onChange,
  options,
}: {
  legend: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string; description: string }[];
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <label
              key={o.value}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                selected ? "border-primary bg-accent" : "bg-background/40 hover:bg-accent/60",
              )}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={selected}
                onChange={() => onChange(o.value)}
                className="mt-1 size-4 shrink-0 accent-(--primary)"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{o.label}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {o.description}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "warning";
  children: ReactNode;
}) {
  const Icon = tone === "warning" ? CircleAlert : Info;
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted/50 px-4 py-3 text-sm leading-relaxed">
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", tone === "warning" ? "text-warning" : "text-muted-foreground")}
        aria-hidden="true"
      />
      <div className="min-w-0 text-muted-foreground">{children}</div>
    </div>
  );
}

export type ConnectionState = "idle" | "checking" | "success" | "error";

/** Test button plus its result, announced to assistive tech. */
export function ConnectionTest({
  status,
  onTest,
  okText,
  failText,
}: {
  status: ConnectionState;
  onTest: () => void;
  okText: string;
  failText: string;
}) {
  const { t } = useInstaller();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-background/40 px-4 py-3">
      <Button
        type="button"
        variant="secondary"
        className="h-11 px-4"
        onClick={onTest}
        disabled={status === "checking"}
      >
        {status === "checking" ? <Loader2 className="animate-spin" /> : null}
        {status === "checking" ? t.common.verifying : t.common.verify}
      </Button>
      <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-start gap-2 text-sm">
        {status === "success" ? (
          <>
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            <span>{okText}</span>
          </>
        ) : status === "error" ? (
          <>
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>{failText}</span>
          </>
        ) : status === "checking" ? (
          <span className="text-muted-foreground">{t.common.verifying}</span>
        ) : (
          <span className="text-muted-foreground">{t.common.notTested}</span>
        )}
      </p>
    </div>
  );
}

export function RadialProgress({ value, label }: { value: number; label: string }) {
  const r = 66;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="relative size-40"
    >
      <svg viewBox="0 0 160 160" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="80" cy="80" r={r} fill="none" strokeWidth="8" className="stroke-muted" />
        <circle
          cx="80"
          cy="80"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          className="stroke-primary transition-[stroke-dashoffset] duration-150 ease-linear motion-reduce:transition-none"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-mono text-3xl font-medium tabular-nums">
        {pct}%
      </span>
    </div>
  );
}

/** Shows a field's error only after it was touched or after a submit attempt. */
export function useFieldErrors<K extends string>(errors: Partial<Record<K, ErrKey>>) {
  const { t } = useInstaller();
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  return {
    err: (key: K): string | undefined => {
      const code = errors[key];
      return code && (all || touched.has(key)) ? t.errors[code] : undefined;
    },
    touch: (key: K) => setTouched((prev) => (prev.has(key) ? prev : new Set(prev).add(key))),
    showAll: () => setAll(true),
  };
}

export function MysqlFields({
  value,
  onPatch,
  err,
  touch,
  sslLabel,
  passwordHint,
}: {
  value: MysqlConn;
  onPatch: (patch: Partial<MysqlConn>) => void;
  err: (key: MysqlField) => string | undefined;
  touch: (key: MysqlField) => void;
  sslLabel: string;
  passwordHint?: string;
}) {
  const { t } = useInstaller();
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <TextField
          label={t.mysql.host}
          value={value.host}
          onChange={(host) => onPatch({ host })}
          onBlur={() => touch("host")}
          error={err("host")}
          placeholder="db.example.test"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          required
        />
        <TextField
          label={t.mysql.port}
          value={value.port}
          onChange={(port) => onPatch({ port })}
          onBlur={() => touch("port")}
          error={err("port")}
          inputMode="numeric"
          autoComplete="off"
          required
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t.mysql.database}
          value={value.database}
          onChange={(database) => onPatch({ database })}
          onBlur={() => touch("database")}
          error={err("database")}
          placeholder="txwiki_demo"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          required
        />
        <TextField
          label={t.mysql.user}
          value={value.user}
          onChange={(user) => onPatch({ user })}
          onBlur={() => touch("user")}
          error={err("user")}
          placeholder="demo_user"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          required
        />
      </div>
      <PasswordField
        label={t.mysql.password}
        value={value.password}
        onChange={(password) => onPatch({ password })}
        onBlur={() => touch("password")}
        error={err("password")}
        hint={passwordHint}
        autoComplete="off"
        required
      />
      <SwitchRow
        label={sslLabel}
        description={t.mysql.sslHint}
        checked={value.ssl}
        onCheckedChange={(ssl) => onPatch({ ssl })}
      />
    </div>
  );
}
