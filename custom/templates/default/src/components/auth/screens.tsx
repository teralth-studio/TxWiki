import { useLiveCaptcha } from "./live-captcha";
import { useQuery } from "@tanstack/react-query";
import { listProviders } from "@wiki-client/endpoints";
import { getSession, type SessionResponse } from "@wiki-client/api";
import { authenticatePasskey } from "@wiki-client/webauthn";
import { signInWithPassword, registerAccount, startOAuth, verifySecondFactor, requestPasswordReset, resetPassword, changePassword, confirmEmail, resendVerification, readResetAccount } from "@wiki-client/endpoints";
const requestError = (error: unknown) => error instanceof Error ? error.message : "No se pudo completar la solicitud.";
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, Check, CheckCircle2, Circle, KeyRound, MailCheck, MailWarning, ShieldCheck, UserX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePrefs, useT, useViewState } from "@/lib/prefs";
import { Brand, LangMenu, PasswordField, Spinner, TextField, ThemeToggle } from "@/components/common/ui";
import { PROVIDER_NAME, ProviderIcon, type OAuthBrand } from "@/components/common/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { wikiConfigQuery } from "@/data/live-wiki";

/* ---------- Card family ---------- */
export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  const state = useViewState();
  const site = useQuery(wikiConfigQuery).data?.site?.name;
  useEffect(() => {
    const previous = document.title;
    document.title = site ? `${title} | ${site}` : title;
    return () => { document.title = previous; };
  }, [site, title]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-rail px-4 py-8">
      <div className="w-full max-w-[25rem] rounded-lg border bg-background shadow-xs">
        <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
          <Brand/>
          <div className="flex shrink-0 items-center">
            {state === "loading" ? <><span className="tx-skel mr-1 size-8" aria-hidden /><span className="tx-skel size-8" aria-hidden /></> : <><LangMenu compact /><ThemeToggle /></>}
          </div>
        </div>
        {state === "loading" ? (
          <div role="status" aria-label="Cargando" className="space-y-4 px-5 py-6">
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
function Providers({ onPick }: { onPick: (id: string) => void }) {
  const t = useT();
  const configured = useQuery({ queryKey: ["login-providers"],
    queryFn: ({ signal }) => listProviders<{ connections: (OAuthBrand & { provider: string; name: string })[] }>({ signal }), retry: false });
  const providers = configured.data?.connections || [];
  if (!providers.length) return null;
  return (
    <>
      <Divider />
      <div className="grid gap-2">
        {providers.map(({provider:p,name,...brand}) => (
          <Button key={p} type="button" variant="outline" className="justify-center bg-card font-normal" onClick={() => onPick(p)}>
            <ProviderIcon id={p} {...brand} className="size-4" />{t("Continuar con {p}", { p: PROVIDER_NAME[p] ?? name })}
          </Button>
        ))}
      </div>
    </>
  );
}
export function Captcha({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string | undefined }) {
  const t = useT();
  return (
    <div>
      <label className={cn("flex items-center gap-3 rounded-md border bg-card px-3 py-3 text-sm", error && "border-danger")}>
        <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        <span className="flex-1">{t("No soy un robot")}</span>
        <span className="tx-label">CAPTCHA</span>
      </label>
      {error ? <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-xs text-danger"><AlertCircle className="size-3.5" aria-hidden />{error}</p> : null}
    </div>
  );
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

function readActionToken() {
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  return hash.get("token") || url.searchParams.get("token") || "";
}

async function runOAuth(provider: string, captchaToken: string, rememberMe = true) {
  const response = await startOAuth<{ url?: string }>(provider, { body: { captchaToken, rememberMe } });
  if (!response.url) throw new Error("No se pudo completar la solicitud.");
  window.location.assign(response.url);
}

function useSignIn() {
  const { refreshSession, t } = usePrefs();
  const navigate = useNavigate();
  return async (result: SessionResponse) => {
    const candidate = new URLSearchParams(window.location.search).get("next") || sessionStorage.getItem("txwiki.return");
    let next = "/";
    if (candidate?.startsWith("/") && !candidate.startsWith("//") && !candidate.includes("\\") &&
        !/[\u0000-\u001f\u007f]/.test(candidate)) {
      try {
        const target = new URL(candidate, window.location.origin);
        if (target.origin === window.location.origin) next = target.pathname + target.search + target.hash;
      } catch {
        next = "/";
      }
    }
    if (result.pendingTwoFactor || result.pendingVerification || result.user?.["mustChangePassword"]) {
      sessionStorage.setItem("txwiki.return",next);
    }
    if (result.pendingTwoFactor) return navigate({ to: "/two-factor" });
    if (result.pendingVerification) return navigate({ to: "/verify" });
    if (result.user?.["mustChangePassword"]) return navigate({ to: "/change-password" });
    await refreshSession();
    toast.success(t("Sesión iniciada."));
    sessionStorage.removeItem("txwiki.return");
    if (next !== "/") window.location.assign(next);
    else await navigate({ to: "/" });
  };
}

/* ---------- /login ---------- */
export function LoginScreen() {
  const t = useT();
  const challenge = useLiveCaptcha();
  const state = useViewState();
  const signIn = useSignIn();
  const seeded = ["password", "captcha", "wrong", "submitting", "unverified"].includes(state);
  const [step, setStep] = useState<"id" | "password">(seeded ? "password" : "id");
  const [id, setId] = useState("");
  const [pw, setPw] = useState("");
  const [remember, setRemember] = useState(true);
  const [captcha, setCaptcha] = useState(false);
  const [busy, setBusy] = useState(state === "submitting");
  const [err, setErr] = useState<{ id?: string; pw?: string; captcha?: string }>(state === "wrong" ? { pw: "Usuario o contraseña incorrectos." } : {});
  const needsCaptcha = state === "captcha";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (step === "id") {
      if (!id.trim()) return setErr({ id: "Escribe tu correo o nombre de usuario." });
      setErr({});
      return setStep("password");
    }
    const next: typeof err = {};
    if (!pw) next.pw = "Escribe tu contraseña.";
    if (needsCaptcha && !captcha) next.captcha = "Completa la verificación.";
    setErr(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    void challenge.get("login").then(captchaToken=>signInWithPassword<SessionResponse>({ body: { email: id.trim(), password: pw, rememberMe: remember, captchaToken } }))
      .then(signIn).catch(error => setErr({ pw: requestError(error) })).finally(() => setBusy(false));
  };

  return (
    <AuthCard title={t("Iniciar sesión")} subtitle={step === "id" ? t("Escribe tu correo o usuario para continuar.") : t("Escribe tu contraseña para entrar.")} footer={<>{t("¿No tienes cuenta?")} <Link to="/register" className="font-medium text-link underline underline-offset-4">{t("Crear cuenta")}</Link></>}>
      {state === "unverified" ? (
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
            {needsCaptcha ? <Captcha checked={captcha} onChange={setCaptcha} error={err.captcha ? t(err.captcha) : undefined} /> : null}
          </>
        )}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Entrando…")}</> : step === "id" ? t("Continuar") : t("Iniciar sesión")}</Button>
      </form>
      <Button type="button" variant="outline" className="w-full bg-card font-normal" onClick={() => { void challenge.get("login").then(token=>authenticatePasskey(remember,token)).then(signIn).catch(error => setErr({ pw: requestError(error) })); }}><KeyRound aria-hidden />{t("Acceder con llave de acceso")}</Button>
      {challenge.view}
      <Providers onPick={provider => { void challenge.get("login").then(token=>runOAuth(provider,token)).catch(error => toast.error(requestError(error))); }} />
    </AuthCard>
  );
}

/* ---------- /register ---------- */
export function RegisterScreen() {
  const t = useT();
  const challenge = useLiveCaptcha();
  const state = useViewState();
  const navigate = useNavigate();
  const [f, setF] = useState({ user: "", email: "", pw: "", pw2: "" });
  const [terms, setTerms] = useState(false);
  const [captcha, setCaptcha] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Record<string, string>>(state === "invalid" ? { user: "Ese nombre de usuario ya está en uso.", email: "Escribe un correo válido.", pw2: "Las contraseñas no coinciden.", terms: "Debes aceptar los términos." } : {});
  const footer = <>{t("¿Ya tienes cuenta?")} <Link to="/login" className="font-medium text-link underline underline-offset-4">{t("Iniciar sesión")}</Link></>;
  if (state === "closed")
    return (
      <AuthCard title={t("Registro cerrado")} footer={footer}>
        <Notice tone="info" icon={<UserX className="size-4" aria-hidden />}><p>{t("Este sitio no admite nuevos registros por ahora. Si necesitas una cuenta, pide una invitación a un administrador.")}</p></Notice>
      </AuthCard>
    );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n: Record<string, string> = {};
    if (f.user.trim().length < 3) n["user"] = "Usa al menos 3 caracteres.";
    if (!/^\S+@\S+\.\S+$/.test(f.email)) n["email"] = "Escribe un correo válido.";
    if (!passwordValid(f.pw)) n["pw"] = "La contraseña no cumple los requisitos.";
    if (f.pw !== f.pw2 || !f.pw2) n["pw2"] = "Las contraseñas no coinciden.";
    if (!terms) n["terms"] = "Debes aceptar los términos.";
    if (state === "captcha" && !captcha) n["captcha"] = "Completa la verificación.";
    setErr(n);
    if (Object.keys(n).length) return;
    setBusy(true);
    void challenge.get("register").then(captchaToken=>registerAccount<SessionResponse>({ body: { username: f.user.trim(), email: f.email.trim(), password: f.pw, captchaToken } }))
      .then(result => navigate({ to: result.pendingVerification ? "/verify" : "/login" }))
      .catch(error => setErr({ email: requestError(error) })).finally(() => setBusy(false));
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
        {state === "captcha" ? <Captcha checked={captcha} onChange={setCaptcha} error={e("captcha")} /> : null}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Creando cuenta…")}</> : t("Crear cuenta")}</Button>
      </form>
      {challenge.view}
      <Providers onPick={provider => { void challenge.get("login").then(token=>runOAuth(provider,token)).catch(error => toast.error(requestError(error))); }} />
    </AuthCard>
  );
}

/* ---------- /verify ---------- */
export function VerifyScreen() {
  const t = useT();
  const variant = useViewState();
  const [token] = useState(readActionToken);
  const [verified, setVerified] = useState<"success" | "expired">();
  const [pendingEmail, setPendingEmail] = useState("");
  useEffect(() => {
    if (!token) {
      void getSession().then(session => setPendingEmail(session.pendingVerification?.email || "")).catch(() => {});
      return;
    }
    const emailChange = new URLSearchParams(location.search).get("type") === "profile-email";
    void confirmEmail(emailChange, { body: { token } }).then(() => setVerified("success")).catch(() => setVerified("expired"));
  }, [token]);
  const state = verified || variant;
  const [phase, setPhase] = useState<"idle" | "sending" | "resent">(state === "sending" ? "sending" : state === "resent" ? "resent" : "idle");
  const back = <Link to="/login" className="inline-flex items-center gap-1 font-medium text-link underline underline-offset-4"><ArrowLeft className="size-3.5" aria-hidden />{t("Volver a iniciar sesión")}</Link>;
  if (state === "success")
    return (
      <AuthCard title={t("Correo verificado")} footer={back}>
        <Notice tone="success" icon={<CheckCircle2 className="size-4" aria-hidden />}><p>{t("Tu dirección se ha confirmado. Ya puedes iniciar sesión.")}</p></Notice>
        <Button asChild className="w-full"><Link to="/login">{t("Iniciar sesión")}</Link></Button>
      </AuthCard>
    );
  const expired = state === "expired";
  const resend = () => {
    setPhase("sending");
    void resendVerification().then(() => setPhase("resent")).catch(error => { setPhase("idle"); toast.error(requestError(error)); });
  };
  return (
    <AuthCard title={expired ? t("Enlace vencido o no válido") : t("Verifica tu correo")} footer={back}>
      {expired ? (
        <Notice tone="danger" icon={<AlertCircle className="size-4" aria-hidden />}><p>{t("El enlace de verificación ha caducado o ya se ha usado. Pide uno nuevo.")}</p></Notice>
      ) : (
        <Notice tone="info" icon={<MailCheck className="size-4" aria-hidden />}><p>{t("Hemos enviado un enlace de verificación a")} <strong className="break-all">{pendingEmail}</strong>.</p><p>{t("Ábrelo para activar tu cuenta. Caduca en 24 horas.")}</p></Notice>
      )}
      {phase === "resent" ? <Notice tone="success" icon={<CheckCircle2 className="size-4" aria-hidden />}><p>{t("Correo reenviado. Revisa también la carpeta de spam.")}</p></Notice> : null}
      <Button type="button" variant={expired ? "default" : "outline"} className="w-full" onClick={resend} disabled={phase === "sending"}>
        {phase === "sending" ? <><Spinner />{t("Enviando…")}</> : expired ? t("Enviar un enlace nuevo") : t("Reenviar correo")}
      </Button>
    </AuthCard>
  );
}

/* ---------- /reset ---------- */
export function ResetScreen() {
  const t = useT();
  const challenge = useLiveCaptcha();
  const variant = useViewState();
  const [token] = useState(readActionToken);
  const [valid, setValid] = useState<boolean>();
  useEffect(() => {
    if (token) void readResetAccount({ body: { token } }).then(() => setValid(true)).catch(() => setValid(false));
  }, [token]);
  const state = token ? valid === undefined ? "loading" : valid ? "new" : "expired" : variant;
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(state === "sent");
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const back = <Link to="/login" className="inline-flex items-center gap-1 font-medium text-link underline underline-offset-4"><ArrowLeft className="size-3.5" aria-hidden />{t("Volver a iniciar sesión")}</Link>;
  if (state === "loading") return <AuthCard title={t("Restablecer contraseña")}><Spinner /></AuthCard>;
  if (state === "expired")
    return (
      <AuthCard title={t("Enlace vencido")} footer={back}>
        <Notice tone="danger" icon={<AlertCircle className="size-4" aria-hidden />}><p>{t("Este enlace para restablecer la contraseña ha caducado. Solicita uno nuevo.")}</p></Notice>
        <Button asChild className="w-full"><Link to="/reset">{t("Solicitar un enlace nuevo")}</Link></Button>
      </AuthCard>
    );
  if (state === "new")
    return (
      <AuthCard title={t("Nueva contraseña")} subtitle={t("Elige una contraseña que no uses en otros sitios.")} footer={back}>
        <form noValidate className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          const n: Record<string, string> = {};
          if (!passwordValid(pw)) n["pw"] = "La contraseña no cumple los requisitos.";
          if (pw !== pw2 || !pw2) n["pw2"] = "Las contraseñas no coinciden.";
          setErr(n);
          if (Object.keys(n).length) return;
          setBusy(true);
          void resetPassword({ body: { token: token, password: pw } })
            .then(() => navigate({ to: "/login" })).catch(error => setErr({ pw: requestError(error) })).finally(() => setBusy(false));
        }}>
          <PasswordField label={t("Nueva contraseña")} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" error={err["pw"] ? t(err["pw"]) : undefined} />
          <PasswordRules value={pw} />
          <PasswordField label={t("Confirmar contraseña")} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" error={err["pw2"] ? t(err["pw2"]) : undefined} />
          {challenge.view}<Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Guardando…")}</> : t("Guardar contraseña")}</Button>
        </form>
      </AuthCard>
    );
  return (
    <AuthCard title={t("Recuperar contraseña")} {...(sent ? {} : { subtitle: t("Te enviaremos un enlace para elegir una contraseña nueva.") })} footer={back}>
      {sent ? (
        <Notice tone="success" icon={<MailCheck className="size-4" aria-hidden />}><p>{t("Si existe una cuenta con ese correo, recibirás un enlace en unos minutos.")}</p><p><button type="button" onClick={() => setSent(false)} className="underline underline-offset-2">{t("Usar otro correo")}</button></p></Notice>
      ) : (
        <form noValidate className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          if (!/^\S+@\S+\.\S+$/.test(email)) return setErr({ email: "Escribe un correo válido." });
          setErr({});
          setBusy(true);
          void challenge.get("forgot").then(captchaToken=>requestPasswordReset({ body: { email, captchaToken } }))
            .then(() => setSent(true)).catch(error => setErr({ email: requestError(error) })).finally(() => setBusy(false));
        }}>
          <TextField label={t("Correo electrónico")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" error={err["email"] ? t(err["email"]) : undefined} />
          {challenge.view}<Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Enviando…")}</> : t("Enviar enlace")}</Button>
        </form>
      )}
    </AuthCard>
  );
}

/* ---------- /change-password ---------- */
export function ChangePasswordScreen() {
  const t = useT();
  const challenge = useLiveCaptcha();
  const signIn = useSignIn();
  const [f, setF] = useState({ old: "", pw: "", pw2: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard title={t("Cambia tu contraseña")} subtitle={t("Por seguridad, debes elegir una contraseña nueva antes de continuar.")}>
      <form noValidate className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        const n: Record<string, string> = {};
        if (!f.old) n["old"] = "Escribe tu contraseña anterior.";
        if (!passwordValid(f.pw)) n["pw"] = "La contraseña no cumple los requisitos.";
        else if (f.pw === f.old) n["pw"] = "La nueva contraseña debe ser distinta de la anterior.";
        if (f.pw !== f.pw2 || !f.pw2) n["pw2"] = "Las contraseñas no coinciden.";
        setErr(n);
        if (Object.keys(n).length) return;
        setBusy(true);
        void challenge.get("change").then(captchaToken=>changePassword<SessionResponse>({ body: { currentPassword: f.old, password: f.pw, captchaToken } }))
          .then(signIn).catch(error => setErr({ old: requestError(error) })).finally(() => setBusy(false));
      }}>
        <PasswordField label={t("Contraseña anterior")} value={f.old} onChange={(e) => setF({ ...f, old: e.target.value })} autoComplete="current-password" error={err["old"] ? t(err["old"]) : undefined} />
        <PasswordField label={t("Nueva contraseña")} value={f.pw} onChange={(e) => setF({ ...f, pw: e.target.value })} autoComplete="new-password" error={err["pw"] ? t(err["pw"]) : undefined} />
        <PasswordRules value={f.pw} />
        <PasswordField label={t("Confirmar contraseña")} value={f.pw2} onChange={(e) => setF({ ...f, pw2: e.target.value })} autoComplete="new-password" error={err["pw2"] ? t(err["pw2"]) : undefined} />
        {challenge.view}<Button type="submit" className="w-full" disabled={busy}>{busy ? <><Spinner />{t("Guardando…")}</> : t("Cambiar contraseña y continuar")}</Button>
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
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = mode === "code" ? code : backup.trim();
    if (mode === "code" ? v.length < 6 : v.length < 8) return setErr(mode === "code" ? "Escribe los seis dígitos." : "Escribe un código de respaldo completo.");
    setBusy(true);
    void verifySecondFactor<SessionResponse>({ body: { code: v, recovery: mode === "backup" } })
      .then(signIn).catch(error => setErr(requestError(error))).finally(() => setBusy(false));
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
