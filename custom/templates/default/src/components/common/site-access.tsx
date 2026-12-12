import { useState, type FormEvent } from "react";
import { KeyRound, Lock, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/prefs";
import { unlockSite } from "@wiki-client/endpoints";

export function SiteAccess({ mode }: { mode: string }) {
  const t = useT();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const passwordMode = mode === "password";
  const accountMode = mode === "account";
  const Icon = passwordMode ? KeyRound : accountMode ? UserRound : Lock;
  const title = passwordMode ? "Ingresa la contraseña" : accountMode ? "Inicia sesión o regístrate" : "Página privada";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const password = new FormData(event.currentTarget).get("password");
    if (typeof password !== "string") return;
    setBusy(true);
    setError("");
    try {
      await unlockSite(password);
      location.reload();
    } catch (cause) {
      setError(t(cause instanceof Error ? cause.message : "No se pudo completar la solicitud."));
    } finally { setBusy(false); }
  }
  return <main className="grid min-h-dvh place-items-center bg-background px-4 py-10">
    <section className="w-full max-w-[27rem] rounded-xl border bg-card p-6 text-center shadow-sm sm:p-9">
      <div className="mx-auto mb-5 grid size-12 place-items-center rounded-xl border bg-muted text-foreground">
        <Icon aria-hidden className="size-5" />
      </div>
      <h1 className="text-2xl leading-tight font-semibold tracking-tight">{t(title)}</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t(passwordMode
        ? "Ingresa la contraseña del sitio para ver su contenido."
        : accountMode ? "Debes tener una cuenta activa para acceder al sitio." : "Solo las personas autorizadas pueden acceder al sitio.")}</p>
      {passwordMode ? <form onSubmit={submit} className="mt-6 grid gap-3 text-start">
        <label className="grid gap-2 text-sm font-medium">
          {t("Contraseña")}
          <input name="password" type="password" maxLength={72} required className="h-10 w-full rounded-md border bg-background px-3 focus-visible:outline-2 focus-visible:outline-ring" />
        </label>
        {error ? <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p> : null}
        <Button type="submit" className="mt-1 w-full" disabled={busy}>{t("Enviar")}</Button>
      </form> : <div className="mt-6 flex flex-wrap justify-center gap-3">
        {accountMode ? <Button asChild variant="outline"><a href="/register">{t("Registrarse")}</a></Button> : null}
        <Button asChild><a href="/login">{t("Iniciar sesión")}</a></Button>
      </div>}
    </section>
  </main>;
}
