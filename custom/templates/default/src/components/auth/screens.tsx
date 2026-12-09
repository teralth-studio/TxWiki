import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, Check, CheckCircle2, Circle, KeyRound, MailCheck, MailWarning, ShieldCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePrefs, useT, useViewState } from "@/lib/prefs";
import { useProviders, useSite } from "@/data/site";
import { api, safeLink, type SessionResponse } from "@/lib/api";
import { authenticatePasskey } from "@/lib/webauthn";
import { CaptchaWidget, useCaptcha } from "./captcha";
import { Brand, LangMenu, PasswordField, Spinner, TextField, ThemeToggle } from "@/components/common/ui";
import { PROVIDER_NAME, ProviderIcon } from "@/components/common/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

/* ---------- Card family ---------- */
export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  const t = useT();
  const state = useViewState();
  const { name } = useSite();
  useEffect(() => { document.title = title + " | " + name; }, [title, name]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-rail px-4 py-8">
      <div className="w-full max-w-[25rem] rounded-lg border bg-background shadow-xs">
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
          <Brand />
          <div className="flex shrink-0 items-center">
            {state === "loading" ? <><span className="tx-skel mr-1 size-8" aria-hidden /><span className="tx-skel size-8" aria-hidden /></> : <><LangMenu compact /><ThemeToggle /></>}
          </div>
        </div>
        {state === "loading" ? (
          <div role="status" aria-label={t("Cargando")} className="space-y-4 px-5 py-6">
            <div className="tx-skel h-6 w-2/5" /><div className="tx-skel h-4 w-4/5" />
            <div className="space-y-2 pt-2"><div className="tx-skel h-3.5 w-24" /><div className="tx-skel h-9" /></div>
            <div className="tx-skel h-9" /><div className="tx-skel h-9" /><div className="tx-skel mx-auto h-3.5 w-1/2" />
          </div>
        ) : (
          <div className="px-5 py-6">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
            <div className="mt-5 space-y-4">{children}</div>
          </div>
        )}
        {footer && state !== "loading" ? <div className="border-t px-5 py-3.5 text-center text-sm text-muted-foreground">{footer}</div> : null}
      </div>
    </main>
  );
}
function Divider() {
  const t = useT();
  return <div className="flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />{t("o continúa con")}<span className="h-px flex-1 bg-border" /></div>;
}
function Providers({ onPick, busy }: { onPick: (id: string) => void; busy: boolean }) {
  const t = useT();
  const providers = useProviders();
  if (!providers.length) return null;
  return (
    <>
      <Divider />
      <div className="grid gap-2">
        {providers.map(({ provider, name }) => (
          <Button key={provider} type="button" disabled={busy} variant="outline" className="justify-center bg-card font-normal" onClick={() => onPick(provider)}>
            <ProviderIcon id={provider} className="size-4" />{t("Continuar con {p}", { p: name })}
          </Button>
        ))}
      </div>
    </>
  );
}
function message(error: unknown) { return error instanceof Error ? error.message : "No se pudo completar la solicitud."; }
const tokenFromUrl = () => new URLSearchParams(window.location.search).get("token") || "";
function returnPath() {
  const path = safeLink(new URLSearchParams(window.location.search).get("next"), []);
  return path.startsWith("/") && !/^\/(?:api|auth|wiki-assets)(?:\/|$)/.test(path) ? path : "/";
}
function useOAuth(captcha: ReturnType<typeof useCaptcha>, rememberMe: boolean) {
  return async (provider: string) => {
    const { url } = await api<{ url: string }>(`/api/auth/oauth/${encodeURIComponent(provider)}/start`, {
      method: "POST", body: { rememberMe, captchaToken: await captcha.getToken() },
    });
    const target = safeLink(url, ["https:"]);
    if (!target.startsWith("https://")) throw new Error("No se pudo completar la solicitud.");
    location.assign(target);
  };
}
function Notice({ tone, icon, children }: { tone: "danger" | "warning" | "success" | "info"; icon: ReactNode; children: ReactNode }) {
  const tones = { danger: "border-danger/35 bg-danger-soft text-danger", warning: "border-warning/35 bg-warning-soft text-warning", success: "border-success/35 bg-success-soft text-success", info: "border-info/35 bg-info-soft text-info" };
  return <div role={tone === "danger" ? "alert" : "status"} className={cn("flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm", tones[tone])}><span className="mt-0.5 shrink-0">{icon}</span><div className="min-w-0 space-y-1">{children}</div></div>;
}
const pwRules = (pw: string) => [
  { ok: pw.length >= 10, label: "Al menos 10 caracteres" },
  { ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw), label: "Mayúsculas y minúsculas" },
  { ok: /\d/.test(pw), label: "Un número" },
  { ok: /[^A-Za-z0-9]/.test(pw), label: "Un símbolo" },
];
export function PasswordRules({ value }: { value: string }) {
  const t = useT();
  return (
    <ul className="grid gap-1 text-xs sm:grid-cols-2" aria-label={t("Requisitos de la contraseña")}>
      {pwRules(value).map((r) => (
        <li key={r.label} className={cn("flex items-center gap-1.5", r.ok ? "text-success" : "text-muted-foreground")}>
          {r.ok ? <Check className="size-3.5" aria-hidden /> : <Circle className="size-3.5" aria-hidden />}{t(r.label)}<span className="sr-only">{r.ok ? ` (${t("cumplido")})` : ` (${t("pendiente")})`}</span>
        </li>
      ))}
    </ul>
  );
}
export const passwordValid = (pw: string) => pwRules(pw).every((r) => r.ok);

function useSignIn() {
  const { refreshSession, t } = usePrefs();
  return async (result: SessionResponse) => {
    if (result.pendingVerification) { location.assign("/verify"); return; }
    if (result.pendingTwoFactor) {
      const next = returnPath();
      location.assign("/two-factor" + (next === "/" ? "" : "?next=" + encodeURIComponent(next)));
      return;
    }
    if (result.user?.["mustChangePassword"]) { location.assign("/change-password"); return; }
    await refreshSession();
    toast.success(t("Sesión iniciada."));
    // codeql[js/client-side-unvalidated-url-redirection] returnPath accepts only safe same-origin app paths and rejects auth/API routes.
    location.assign(returnPath());
  };
}

export function LoginScreen() {
  const t = useT();
  const prefs = usePrefs();
  const signIn = useSignIn();
  const [step, setStep] = useState<"id" | "password">("id");
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [err, setErr] = useState<{ id?: string; pw?: string; captcha?: string }>({});
  const captcha = useCaptcha();
  const oauth = useOAuth(captcha, remember);
  const run = async (action: () => Promise<void>) => {
    setErr({});
    setBusy(true);
    try { await action(); }
    catch (error) { setErr({ pw: message(error) }); }
    finally { setAttempt(count => count + 1); setBusy(false); }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === "id") {
      if (!id.trim()) return setErr({ id: "Escribe tu correo o nombre de usuario." });
      setErr({});
      setStep("password");
      return;
    }
    if (!pw) { setErr({ pw: "Escribe tu contraseña." }); return; }
    void run(async () => signIn(await api<SessionResponse>("/api/auth/login", {
      method: "POST", body: { email: id, password: pw, rememberMe: remember, captchaToken: await captcha.getToken() },
    })));
  };

  return (
    <AuthCard title={t("Iniciar sesión")} subtitle={step === "id" ? t("Escribe tu correo o usuario para continuar.") : t("Escribe tu contraseña para entrar.")} footer={<>{t("¿No tienes cuenta?")} <Link to="/register" className="font-medium text-link underline underline-offset-4">{t("Crear cuenta")}</Link></>}>
      {prefs.pendingVerification ? (
        <Notice tone="warning" icon={<MailWarning className="size-4" aria-hidden />}>
          <p className="font-medium">{t("Tu correo aún no está verificado.")}</p>
          <p><Link to="/verify" className="underline underline-offset-2">{t("Reenviar el correo de verificación")}</Link></p>
        </Notice>
      ) : null}
      <form onSubmit={submit} noValidate className="space-y-4">
        {step === "id" ? (
          <TextField label={t("Correo o usuario")} value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" autoFocus error={err.id ? t(err.id) : undefined} />
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
              <span className="min-w-0 truncate">{id}</span>
              <button type="button" onClick={() => { setStep("id"); setErr({}); }} className="shrink-0 text-xs font-medium text-link underline underline-offset-2">{t("Cambiar")}</button>
            </div>
            <PasswordField label={t("Contraseña")} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus error={err.pw ? t(err.pw) : undefined} disabled={busy} />
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label className="flex items-center gap-2"><Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} />{t("Recordar sesión")}</label>
              <Link to="/reset" className="text-link underline underline-offset-4">{t("¿Olvidaste tu contraseña?")}</Link>
            </div>
          </>
        )}
        <CaptchaWidget captcha={captcha} attempt={attempt} />
        {step === "id" && err.pw ? <p role="alert" className="text-sm text-danger">{t(err.pw)}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Entrando…")}</> : step === "id" ? t("Continuar") : t("Iniciar sesión")}</Button>
      </form>
      <Button type="button" variant="outline" className="w-full bg-card font-normal" disabled={busy} onClick={() => void run(async () => signIn(await authenticatePasskey(remember, await captcha.getToken())))}><KeyRound aria-hidden />{t("Acceder con llave de acceso")}</Button>
      <Providers busy={busy} onPick={provider => void run(() => oauth(provider))} />
    </AuthCard>
  );
}

/* ---------- /register ---------- */
export function RegisterScreen() {
  const t = useT();
  const site = useSite();
  const captcha = useCaptcha();
  const oauth = useOAuth(captcha, false);
  const [attempt, setAttempt] = useState(0);
  const [f, setF] = useState({ user: "", email: "", pw: "", pw2: "" });
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const footer = <>{t("¿Ya tienes cuenta?")} <Link to="/login" className="font-medium text-link underline underline-offset-4">{t("Iniciar sesión")}</Link></>;
  if (!site.loading && site.registration === false)
    return (
      <AuthCard title={t("Registro cerrado")} footer={footer}>
        <Notice tone="info" icon={<UserX className="size-4" aria-hidden />}><p>{t("Este sitio no admite nuevos registros por ahora. Si necesitas una cuenta, pide una invitación a un administrador.")}</p></Notice>
      </AuthCard>
    );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n: Record<string, string> = {};
    if (f.user.trim().length < 3) n["user"] = "Usa al menos 3 caracteres.";
    if (!/^\S+@\S+\.\S+$/.test(f.email)) n["email"] = "Escribe un correo válido.";
    if (!passwordValid(f.pw)) n["pw"] = "La contraseña no cumple los requisitos.";
    if (f.pw !== f.pw2 || !f.pw2) n["pw2"] = "Las contraseñas no coinciden.";
    if (!terms) n["terms"] = "Debes aceptar los términos.";
    setErr(n);
    if (Object.keys(n).length) return;
    setBusy(true);
    try {
      await api("/api/auth/register", { method: "POST", body: { username: f.user, email: f.email, password: f.pw, captchaToken: await captcha.getToken("register") } });
      location.assign("/verify");
    } catch (error) { setErr({ request: message(error) }); }
    finally { setAttempt(count => count + 1); setBusy(false); }
  };
  const e = (k: string) => (err[k] ? t(err[k]) : undefined);
  return (
    <AuthCard title={t("Crear cuenta")} subtitle={t("Únete para seguir páginas y participar.")} footer={footer}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label={t("Usuario")} value={f.user} onChange={(ev) => setF({ ...f, user: ev.target.value })} autoComplete="username" error={e("user")} />
        <TextField label={t("Correo electrónico")} type="email" value={f.email} onChange={(ev) => setF({ ...f, email: ev.target.value })} autoComplete="email" error={e("email")} />
        <PasswordField label={t("Contraseña")} value={f.pw} onChange={(ev) => setF({ ...f, pw: ev.target.value })} autoComplete="new-password" error={e("pw")} />
        <PasswordRules value={f.pw} />
        <PasswordField label={t("Confirmar contraseña")} value={f.pw2} onChange={(ev) => setF({ ...f, pw2: ev.target.value })} autoComplete="new-password" error={e("pw2")} />
        <div>
          <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={terms} onCheckedChange={(v) => setTerms(v === true)} aria-invalid={err["terms"] ? true : undefined} /><span>{t("Acepto los términos de uso y la política de privacidad.")}</span></label>
          {err["terms"] ? <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs text-danger"><AlertCircle className="size-3.5" aria-hidden />{t(err["terms"])}</p> : null}
        </div>
        <CaptchaWidget captcha={captcha} attempt={attempt} />
        {err["request"] ? <p role="alert" className="text-sm text-danger">{t(err["request"])}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Creando cuenta…")}</> : t("Crear cuenta")}</Button>
      </form>
      <Providers busy={busy} onPick={provider => void oauth(provider).catch(error => setErr({ request: message(error) }))} />
    </AuthCard>
  );
}

/* ---------- /verify ---------- */
export function VerifyScreen() {
  const { t, pendingVerification, ready } = usePrefs();
  const token = useRef(tokenFromUrl());
  const sent = useRef(false);
  const [state, setState] = useState("default");
  const [phase, setPhase] = useState<"idle" | "sending" | "resent">("idle");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const captcha = useCaptcha();
  useEffect(() => {
    if (!ready || !token.current || sent.current) return;
    sent.current = true;
    const emailChange = new URLSearchParams(location.search).get("purpose") === "email-change";
    void api(emailChange ? "/api/profile/email/confirm" : "/api/auth/verify", { method: "POST", body: { token: token.current } })
      .then(() => setState("success")).catch(() => setState("expired"));
  }, [ready]);
  const back = <Link to="/login" className="inline-flex items-center gap-1 font-medium text-link underline underline-offset-4"><ArrowLeft className="size-3.5" aria-hidden />{t("Volver a iniciar sesión")}</Link>;
  if (state === "success")
    return (
      <AuthCard title={t("Correo verificado")} footer={back}>
        <Notice tone="success" icon={<CheckCircle2 className="size-4" aria-hidden />}><p>{t("Tu dirección se ha confirmado. Ya puedes iniciar sesión.")}</p></Notice>
        <Button asChild className="w-full"><Link to="/login">{t("Iniciar sesión")}</Link></Button>
      </AuthCard>
    );
  const expired = state === "expired";
  const resend = async () => {
    setPhase("sending");
    setError("");
    try {
      await api("/api/auth/resend-verification", { method: "POST", body: { captchaToken: await captcha.getToken("verify") } });
      setPhase("resent");
    } catch (cause) { setPhase("idle"); setError(message(cause)); }
    finally { setAttempt(count => count + 1); }
  };
  return (
    <AuthCard title={expired ? t("Enlace vencido o no válido") : t("Verifica tu correo")} footer={back}>
      {expired ? (
        <Notice tone="danger" icon={<AlertCircle className="size-4" aria-hidden />}><p>{t("El enlace de verificación ha caducado o ya se ha usado. Pide uno nuevo.")}</p></Notice>
      ) : (
        <Notice tone="info" icon={<MailCheck className="size-4" aria-hidden />}><p>{t("Hemos enviado un enlace de verificación a")} <strong className="break-all">{pendingVerification?.email || ""}</strong>.</p><p>{t("Ábrelo para activar tu cuenta. Caduca en 24 horas.")}</p></Notice>
      )}
      {phase === "resent" ? <Notice tone="success" icon={<CheckCircle2 className="size-4" aria-hidden />}><p>{t("Correo reenviado. Revisa también la carpeta de spam.")}</p></Notice> : null}
      {error ? <p role="alert" className="text-sm text-danger">{t(error)}</p> : null}
      {pendingVerification ? <><CaptchaWidget captcha={captcha} attempt={attempt} /><Button type="button" variant={expired ? "default" : "outline"} className="w-full" onClick={resend} disabled={phase === "sending"}>
        {phase === "sending" ? <><Spinner />{t("Enviando…")}</> : expired ? t("Enviar un enlace nuevo") : t("Reenviar correo")}
      </Button></> : null}
    </AuthCard>
  );
}

/* ---------- /reset ---------- */
export function ResetScreen() {
  const t = useT();
  const token = useRef(tokenFromUrl());
  const [state, setState] = useState(token.current ? "checking" : "default");
  const captcha = useCaptcha();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!token.current) return;
    void api("/api/auth/reset-account", { method: "POST", body: { token: token.current } })
      .then(() => setState("new")).catch(() => setState("expired"));
  }, []);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const back = <Link to="/login" className="inline-flex items-center gap-1 font-medium text-link underline underline-offset-4"><ArrowLeft className="size-3.5" aria-hidden />{t("Volver a iniciar sesión")}</Link>;
  if (state === "checking") return <AuthCard title={t("Recuperar contraseña")}><Spinner /></AuthCard>;
  if (state === "expired")
    return (
      <AuthCard title={t("Enlace vencido")} footer={back}>
        <Notice tone="danger" icon={<AlertCircle className="size-4" aria-hidden />}><p>{t("Este enlace para restablecer la contraseña ha caducado. Solicita uno nuevo.")}</p></Notice>
        <Button asChild className="w-full"><a href="/reset">{t("Solicitar un enlace nuevo")}</a></Button>
      </AuthCard>
    );
  if (state === "new")
    return (
      <AuthCard title={t("Nueva contraseña")} subtitle={t("Elige una contraseña que no uses en otros sitios.")} footer={back}>
        <form noValidate className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          const n: Record<string, string> = {};
          if (!passwordValid(pw)) n["pw"] = "La contraseña no cumple los requisitos.";
          if (pw !== pw2 || !pw2) n["pw2"] = "Las contraseñas no coinciden.";
          setErr(n);
          if (Object.keys(n).length) return;
          setBusy(true);
          try {
            await api("/api/auth/reset", { method: "POST", body: { token: token.current, password: pw, captchaToken: await captcha.getToken("reset") } });
            toast.success(t("Contraseña actualizada."));
            location.assign("/login");
          } catch (error) { setErr({ request: message(error) }); }
          finally { setAttempt(count => count + 1); setBusy(false); }
        }}>
          <PasswordField label={t("Nueva contraseña")} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" error={err["pw"] ? t(err["pw"]) : undefined} />
          <PasswordRules value={pw} />
          <PasswordField label={t("Confirmar contraseña")} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" error={err["pw2"] ? t(err["pw2"]) : undefined} />
          <CaptchaWidget captcha={captcha} attempt={attempt} />
          {err["request"] ? <p role="alert" className="text-sm text-danger">{t(err["request"])}</p> : null}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Guardando…")}</> : t("Guardar contraseña")}</Button>
        </form>
      </AuthCard>
    );
  return (
    <AuthCard title={t("Recuperar contraseña")} {...(sent ? {} : { subtitle: t("Te enviaremos un enlace para elegir una contraseña nueva.") })} footer={back}>
      {sent ? (
        <Notice tone="success" icon={<MailCheck className="size-4" aria-hidden />}><p>{t("Si existe una cuenta con ese correo, recibirás un enlace en unos minutos.")}</p><p><button type="button" onClick={() => setSent(false)} className="underline underline-offset-2">{t("Usar otro correo")}</button></p></Notice>
      ) : (
        <form noValidate className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          if (!/^\S+@\S+\.\S+$/.test(email)) return setErr({ email: "Escribe un correo válido." });
          setErr({});
          setBusy(true);
          try {
            await api("/api/auth/forgot", { method: "POST", body: { email, captchaToken: await captcha.getToken("forgot") } });
            setSent(true);
          } catch (error) { setErr({ request: message(error) }); }
          finally { setAttempt(count => count + 1); setBusy(false); }
        }}>
          <TextField label={t("Correo electrónico")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" error={err["email"] ? t(err["email"]) : undefined} />
          <CaptchaWidget captcha={captcha} attempt={attempt} />
          {err["request"] ? <p role="alert" className="text-sm text-danger">{t(err["request"])}</p> : null}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Enviando…")}</> : t("Enviar enlace")}</Button>
        </form>
      )}
    </AuthCard>
  );
}

/* ---------- /change-password ---------- */
export function ChangePasswordScreen() {
  const t = useT();
  const captcha = useCaptcha();
  const [attempt, setAttempt] = useState(0);
  const [f, setF] = useState({ old: "", pw: "", pw2: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard title={t("Cambia tu contraseña")} subtitle={t("Por seguridad, debes elegir una contraseña nueva antes de continuar.")}>
      <form noValidate className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        const n: Record<string, string> = {};
        if (!f.old) n["old"] = "Escribe tu contraseña anterior.";
        if (!passwordValid(f.pw)) n["pw"] = "La contraseña no cumple los requisitos.";
        else if (f.pw === f.old) n["pw"] = "La nueva contraseña debe ser distinta de la anterior.";
        if (f.pw !== f.pw2 || !f.pw2) n["pw2"] = "Las contraseñas no coinciden.";
        setErr(n);
        if (Object.keys(n).length) return;
        setBusy(true);
        try {
          await api("/api/auth/password", { method: "POST", body: { currentPassword: f.old, password: f.pw, captchaToken: await captcha.getToken("change") } });
          location.assign("/");
        } catch (error) { setErr({ request: message(error) }); }
        finally { setAttempt(count => count + 1); setBusy(false); }
      }}>
        <PasswordField label={t("Contraseña anterior")} value={f.old} onChange={(e) => setF({ ...f, old: e.target.value })} autoComplete="current-password" error={err["old"] ? t(err["old"]) : undefined} />
        <PasswordField label={t("Nueva contraseña")} value={f.pw} onChange={(e) => setF({ ...f, pw: e.target.value })} autoComplete="new-password" error={err["pw"] ? t(err["pw"]) : undefined} />
        <PasswordRules value={f.pw} />
        <PasswordField label={t("Confirmar contraseña")} value={f.pw2} onChange={(e) => setF({ ...f, pw2: e.target.value })} autoComplete="new-password" error={err["pw2"] ? t(err["pw2"]) : undefined} />
        <CaptchaWidget captcha={captcha} attempt={attempt} />
        {err["request"] ? <p role="alert" className="text-sm text-danger">{t(err["request"])}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Guardando…")}</> : t("Cambiar contraseña y continuar")}</Button>
      </form>
    </AuthCard>
  );
}

/* ---------- Six-digit code: paste, auto-advance, backspace ---------- */
export function CodeInput({ value, onChange, invalid, label }: { value: string; onChange: (v: string) => void; invalid?: boolean; label: string }) {
  const t = useT();
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const chars = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const set = (i: number, ch: string) => {
    const next = chars.slice();
    next[i] = ch;
    onChange(next.join(""));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === "Backspace" && !chars[i] && i > 0) {
      e.preventDefault();
      set(i - 1, "");
      refs.current[i - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
  };
  const onPaste = (e: ClipboardEvent) => {
    const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!digits) return;
    e.preventDefault();
    onChange(digits);
    refs.current[Math.min(digits.length, 5)]?.focus();
  };
  return (
    <div role="group" aria-label={label} className="flex justify-between gap-1.5 sm:gap-2" onPaste={onPaste}>
      {chars.map((ch, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} value={ch} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={1} aria-label={`${t("Dígito")} ${i + 1}`} aria-invalid={invalid ? true : undefined}
          onChange={(e) => {
            const d = e.target.value.replace(/\D/g, "").slice(-1);
            set(i, d);
            if (d && i < 5) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => onKey(e, i)}
          onFocus={(e) => e.target.select()}
          className={cn("h-12 w-full min-w-0 rounded-md border border-input bg-card text-center font-mono text-xl", invalid && "border-danger")} />
      ))}
    </div>
  );
}

/* ---------- /two-factor ---------- */
export function TwoFactorScreen() {
  const t = useT();
  const signIn = useSignIn();
  const [mode, setMode] = useState<"code" | "backup">("code");
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState("");
  const [err, setErr] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setErr(undefined), [mode]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const v = mode === "code" ? code : backup.trim();
    if (mode === "code" ? v.length < 6 : v.length < 8) return setErr(mode === "code" ? "Escribe los seis dígitos." : "Escribe un código de respaldo completo.");
    setBusy(true);
    try {
      await signIn(await api<SessionResponse>("/api/auth/two-factor/verify", { method: "POST", body: { code: v, recovery: mode === "backup" } }));
    } catch (error) { setErr(message(error)); }
    finally { setBusy(false); }
  };
  return (
    <AuthCard title={t("Verificación en dos pasos")} subtitle={mode === "code" ? t("Escribe el código de seis dígitos de tu aplicación de autenticación.") : t("Escribe uno de tus códigos de respaldo. Cada código solo sirve una vez.")} footer={<Link to="/login" className="inline-flex items-center gap-1 font-medium text-link underline underline-offset-4"><ArrowLeft className="size-3.5" aria-hidden />{t("Volver a iniciar sesión")}</Link>}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {mode === "code" ? (
          <CodeInput value={code} onChange={(v) => { setCode(v); setErr(undefined); }} invalid={!!err} label={t("Código de seis dígitos")} />
        ) : (
          <TextField label={t("Código de respaldo")} value={backup} onChange={(e) => setBackup(e.target.value)} placeholder="xxxx-xxxx" className="font-mono" autoComplete="off" autoFocus />
        )}
        {err ? <p role="alert" className="flex items-center gap-1.5 text-xs text-danger"><AlertCircle className="size-3.5" aria-hidden />{t(err)}</p> : null}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Verificando…")}</> : <><ShieldCheck aria-hidden />{t("Verificar")}</>}</Button>
      </form>
      <p className="text-center text-sm">
        <button type="button" onClick={() => setMode(mode === "code" ? "backup" : "code")} className="font-medium text-link underline underline-offset-4">{mode === "code" ? t("Usar un código de respaldo") : t("Usar la aplicación de autenticación")}</button>
      </p>
    </AuthCard>
  );
}
