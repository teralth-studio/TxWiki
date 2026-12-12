import { profileName } from "@/data/users";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, Check, Download, Eye, EyeOff, ExternalLink, Fingerprint, ImagePlus, Info, KeyRound, Lock, MailCheck, Plug, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, usePrefs, useT } from "@/lib/prefs";
import { type Lang } from "@/lib/i18n";
import { useSite, type Provider } from "@/data/site";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { localImage, safeLink, text } from "@/lib/presentation";
import { readAccount, confirmProfileEmail, saveAccount, updateAvatar, requestEmailChange, readPublicSettings, savePublicSettings, updateBanner, saveNotifications, linkProvider, unlinkProvider, changePassword, listPasskeys, setupSecondFactor, activateSecondFactor, disableSecondFactor, regenerateRecoveryCodes, deletePasskey } from "@wiki-client/endpoints";
import { registerPasskey } from "@wiki-client/webauthn";
import { CaptchaWidget, useCaptcha } from "@/components/auth/captcha";
import { toUser } from "@/data/users";
import { CopyButton, EmptyState, PasswordDialog, PasswordField, Pill, RoleBadge, Spinner, TextField, UserAvatar } from "@/components/common/ui";
import { ProviderIcon } from "@/components/common/icons";
import { CodeInput, PasswordRules, passwordValid } from "@/components/auth/screens";
import { BioEditor } from "@/components/editor/bio-editor";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/* ---------- Shared pieces ---------- */
function Block({ title, desc, children, footer, id }: { title: string; desc?: string; children: ReactNode; footer?: ReactNode; id?: string }) {
  return (
    <section id={id} aria-label={title} className="rounded-lg border bg-card">
      <header className="border-b px-4 py-3 sm:px-5"><h2 className="font-semibold">{title}</h2>{desc ? <p className="mt-0.5 text-sm text-muted-foreground">{desc}</p> : null}</header>
      <div className="space-y-4 px-4 py-4 sm:px-5">{children}</div>
      {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/40 px-4 py-2.5 sm:px-5">{footer}</footer> : null}
    </section>
  );
}
function useSaver() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    async save(action: () => Promise<void>, msg?: string) {
      if (busy) return;
      setBusy(true);
      try { await action(); toast.success(msg || t("Cambios guardados.")); }
      catch (error) { toast.error(t(error instanceof Error ? error.message : "No se pudo completar la solicitud.")); }
      finally { setBusy(false); }
    },
  };
}
const notificationOptions = [
  ["loginNotifications", "Nuevos inicios de sesión", "Te avisamos cuando alguien entra en tu cuenta desde un dispositivo nuevo."],
  ["followerNotifications", "Nuevo seguidor", "Te avisamos cuando alguien empieza a seguirte."],
  ["feedPostNotifications", "Nuevo mensaje en tu feed", "Te avisamos cuando alguien publica en tu perfil."],
  ["feedReplyNotifications", "Nueva respuesta en tu feed", "Te avisamos cuando alguien responde a una publicación de tu perfil."],
] as const;
type NotificationPreferences = Partial<Record<(typeof notificationOptions)[number][0], boolean>>;

type Profile = {
  user: Record<string, unknown>;
  profile: NotificationPreferences & { fullName?: string; avatar?: string; preferredLanguage?: string; timeZone?: string | null; usernameChangeAvailableAt?: number };
  timeZones?: string[];
  connections: { provider: Provider; name: string; linked: { displayName: string } | null }[];
};
export function useAccount() {
  return useQuery({ queryKey: ["profile-account"], queryFn: () => readAccount<Profile>(), staleTime: 15_000 });
}
function SaveBar({ dirty, busy, onSave, onCancel, label }: { dirty: boolean; busy: boolean; onSave: () => void; onCancel: () => void; label?: string }) {
  const t = useT();
  return (
    <>
      {dirty && !busy ? <span className="mr-auto"><Pill tone="warning">{t("Cambios sin guardar")}</Pill></span> : null}
      <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={!dirty || busy}>{t("Cancelar")}</Button>
      <Button type="button" size="sm" onClick={onSave} disabled={!dirty || busy}>{busy ? <><Spinner />{t("Guardando…")}</> : (label ?? t("Guardar"))}</Button>
    </>
  );
}
function ToggleRow({ label, desc, checked, onChange, disabled }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-2.5">
      <span className="min-w-0"><span className="block text-sm font-medium">{label}</span>{desc ? <span className="block text-sm text-muted-foreground">{desc}</span> : null}</span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </label>
  );
}
function useMe() {
  const { me } = usePrefs();
  const { data } = useAccount();
  if (!me || !data) throw new Error("Settings need a signed-in user");
  return toUser({ ...data.user, ...data.profile });
}

/* ---------- /settings/summary ---------- */
export function SummarySection() {
  const { t, lang, timeZone } = usePrefs();
  const me = useMe();
  const { enabledLanguages } = useSite(lang);
  const { data } = useAccount();
  const rows: [string, ReactNode][] = [
    [t("Usuario"), <span key="u" className="font-mono text-[0.9em]">@{me.username}</span>],
    [t("Nombre"), me.name],
    [t("Correo electrónico"), me.email],
    [t("Miembro desde"), formatDate(me.joined, lang, false, timeZone)],
    [t("Idioma"), enabledLanguages.find(l => l.code === lang)?.name],
    [t("Autenticación"), <span key="a" className="flex flex-wrap gap-1.5"><Pill tone="success"><ShieldCheck className="size-3" aria-hidden />{t(data?.user["twoFactorEnabled"] ? "2FA activa" : "Desactivada")}</Pill><Pill>{t("Contraseña")}</Pill>{data?.connections.filter(entry => entry.linked).map(entry => <Pill key={entry.provider}>{entry.name}</Pill>)}</span>],
  ];
  return (
    <Block title={t("Resumen")} desc={t("Tu identidad y el estado de tu cuenta.")}>
      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar user={me} size={64} />
        <div className="min-w-0"><p className="truncate text-lg font-semibold">{me.name}</p><p className="truncate text-sm text-muted-foreground">@{me.username}</p><p className="mt-1.5"><RoleBadge role={me.role} /></p></div>
      </div>
      <dl className="divide-y border-y text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 font-medium">{v}</dd></div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline"><Link to="/profile/$id" params={{ id: profileName(me.username, me.id) }}><ExternalLink aria-hidden />{t("Ver perfil público")}</Link></Button>
        <Button asChild size="sm" variant="outline"><Link to="/settings/$section" params={{ section: "security" }}><Lock aria-hidden />{t("Seguridad")}</Link></Button>
      </div>
    </Block>
  );
}

/* ---------- /settings/settings ---------- */
function useAccountPermission(key: string) {
  return usePrefs().me?.permissions?.includes("account." + key) ?? true;
}

export function AccountSection() {
  const { t, lang, setLang, refreshSession, timeZone } = usePrefs();
  const me = useMe();
  const client = useQueryClient();
  const { enabledLanguages, timezone: siteTimeZone } = useSite(lang);
  const account = useAccount().data!;
  const preferred = enabledLanguages.find(item => item.code === account.profile.preferredLanguage)?.code || lang;
  const canUploadAvatar = useAccountPermission("avatar");
  const canChangeUsername = useAccountPermission("username");
  const canChangeName = useAccountPermission("full_name");
  const canChangeEmail = useAccountPermission("email");
  const cooldown = Number(account.profile.usernameChangeAvailableAt);
  const locked = cooldown > Date.now();
  const saver = useSaver();
  const [photo, setPhoto] = useState<File | null | undefined>();
  const [f, setF] = useState({ username: me.username, name: account.profile.fullName || "", lang: preferred, zone: account.profile.timeZone || "" });
  const [err, setErr] = useState<string | undefined>();
  const profileChanged = f.username !== me.username || f.name !== (account.profile.fullName || "") ||
    f.lang !== preferred || f.zone !== (account.profile.timeZone || "");
  const dirty = photo !== undefined || profileChanged;
  const reset = () => { setPhoto(undefined); setF({ username: me.username, name: account.profile.fullName || "", lang: preferred, zone: account.profile.timeZone || "" }); setErr(undefined); };

  const [email, setEmail] = useState("");
  const [emailErr, setEmailErr] = useState<string | undefined>();
  const [ask, setAsk] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(location.href);
    const token = url.searchParams.get("email-token");
    if (!token) return;
    url.searchParams.delete("email-token");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    void confirmProfileEmail({ body: { token } })
      .then(() => location.assign("/login"))
      .catch(error => setEmailErr(t(error instanceof Error ? error.message : "No se pudo completar la solicitud.")));
  }, []);

  const photoPreview = photo
    ? <div role="status" className="flex size-16 items-center justify-center rounded-full bg-muted text-muted-foreground"><ImagePlus className="size-6" aria-hidden /><span className="sr-only">{t("Foto seleccionada")}</span></div>
    : <UserAvatar user={me} size={64} hidePhoto={photo === null} />;

  return (
    <>
      <Block title={t("Perfil de la cuenta")} desc={t("Foto, nombre de usuario, nombre, idioma y zona horaria.")}
        footer={<SaveBar dirty={dirty} busy={saver.busy} onCancel={reset} onSave={() => {
          if (f.username !== me.username && f.username.trim().length < 3) return setErr(t("Usa al menos 3 caracteres."));
          setErr(undefined);
          void saver.save(async () => {
            if (profileChanged)
              await saveAccount({ body: { username: f.username, fullName: f.name, preferredLanguage: f.lang, timeZone: f.zone || null } });
            if (photo !== undefined) {
              const body = new FormData();
              if (photo) body.append("avatar", photo);
              await updateAvatar(photo ? { method: "POST", body } : { method: "DELETE" });
            }
            await client.invalidateQueries({ queryKey: ["profile-account"] });
            await refreshSession();
            setLang(f.lang);
            setPhoto(undefined);
          });
        }} />}>
        <div className="flex flex-wrap items-center gap-4">
          {photoPreview}
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-2">
              {canUploadAvatar ? <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><ImagePlus aria-hidden />{t("Elegir foto")}<input type="file" accept="image/*" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (file) setPhoto(file); }} /></label></Button> : null}
              <Button type="button" size="sm" variant="ghost" className="text-danger hover:text-danger" onClick={() => setPhoto(null)} disabled={photo === null}><Trash2 aria-hidden />{t("Quitar")}</Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("JPG o PNG, mínimo 256 × 256 px.")}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("Usuario")} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} disabled={locked || !canChangeUsername} error={err}
            hint={locked ? `${t("Cambiaste tu usuario hace poco. Podrás cambiarlo de nuevo el")} ${formatDate(new Date(cooldown).toISOString(), lang, false, timeZone)}.` : t("Solo puedes cambiarlo una vez cada 30 días.")} />
          <TextField label={t("Nombre completo")} value={f.name} disabled={!canChangeName} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="space-y-1.5">
            <Label htmlFor="set-lang">{t("Idioma")}</Label>
            <Select value={f.lang} onValueChange={(v) => setF({ ...f, lang: v as Lang })}>
              <SelectTrigger id="set-lang" className="bg-card"><SelectValue /></SelectTrigger>
              <SelectContent>{enabledLanguages.map((l) => <SelectItem key={l.code} value={l.code}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-time-zone">{t("Zona horaria")}</Label>
            <select id="set-time-zone" value={f.zone} onChange={e => setF({ ...f, zone: e.target.value })}
              className="block h-9 w-full rounded-md border border-input bg-card px-3 text-sm">
              <option value="">{t("Usar la zona horaria del sitio")} ({siteTimeZone})</option>
              {account.timeZones?.map(zone => <option key={zone} value={zone}>{zone}</option>)}
            </select>
          </div>
        </div>
      </Block>

      <Block title={t("Correo electrónico")} desc={t("Para cambiarlo confirmaremos tu contraseña y la nueva dirección.")}>
        <p className="text-sm">{t("Correo actual")}: <strong className="break-all">{me.email}</strong></p>
        {!canChangeEmail ? null : pending ? (
          <div role="status" className="flex items-start gap-2.5 rounded-md border border-info/35 bg-info-soft px-3 py-2.5 text-sm text-info">
            <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0 space-y-1"><p>{t("Hemos enviado un enlace de confirmación a")} <strong className="break-all">{pending}</strong>. {t("El cambio se aplicará cuando lo abras.")}</p></div>
          </div>
        ) : (
          <form noValidate className="flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (!/^\S+@\S+\.\S+$/.test(email)) return setEmailErr(t("Escribe un correo válido.")); setEmailErr(undefined); setAsk(true); }}>
            <TextField wrapClass="min-w-0 flex-1 basis-60" label={t("Nuevo correo")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={emailErr} />
            <Button type="submit" size="sm" className="mt-[1.65rem]" disabled={!email}>{t("Cambiar correo")}</Button>
          </form>
        )}
        <PasswordDialog open={ask} onOpenChange={setAsk} title={t("Confirmar cambio de correo")} description={`${t("Nuevo correo")}: ${email}`} confirmLabel={t("Enviar confirmación")} onConfirm={async password => { await requestEmailChange({ body: { email, password } }); setPending(email); setEmail(""); toast.success(t("Te hemos enviado un correo de confirmación.")); }} />
      </Block>
    </>
  );
}

/* ---------- /settings/public ---------- */
const VIS = [
  ["show_name", "Nombre"], ["show_email", "Correo electrónico"], ["show_avatar", "Avatar"],
  ["show_role", "Rol"], ["show_joined", "Fecha de registro"], ["show_presence", "Última actividad"],
  ["show_followers", "Seguidores"], ["show_activity", "Actividad"],
] as const;
type PublicSettings = Record<string, unknown>;
export function PublicSection() {
  const t = useT();
  const query = useQuery({ queryKey: ["profile-public-settings"], queryFn: () => readPublicSettings<{ settings: PublicSettings }>() });
  if (query.isPending) return <SettingsSkeleton />;
  if (query.error || !query.data) return <p role="alert">{t("No se pudo completar la solicitud.")}</p>;
  return <PublicForm settings={query.data.settings} />;
}
function PublicForm({ settings }: { settings: PublicSettings }) {
  const canEditBiography = useAccountPermission("biography");
  const t = useT();
  const me = useMe();
  const saver = useSaver();
  const client = useQueryClient();
  const [htmlMode, setHtmlMode] = useState(false);
  const canEditHtml = Boolean(me.permissions?.includes("admin.view") || me.role === "Administrador");
  const [banner, setBanner] = useState<File | null | undefined>();
  const init = {
    on: Boolean(settings["is_public"]),
    vis: Object.fromEntries(VIS.map(([key]) => [key, Boolean(settings[key])])),
    feed: text(settings["feed_policy"]) || "nobody", bio: text(settings["biography"]),
  };
  const [f, setF] = useState(init);
  const [dirty, setDirty] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const upd = (patch: Partial<typeof init>) => { setF(value => ({ ...value, ...patch })); setDirty(true); };
  const hasSavedCover = Boolean(localImage(settings["banner"]));
  const hasCover = banner === null ? false : Boolean(banner || hasSavedCover);
  const save = () => void saver.save(async () => {
    const result = await savePublicSettings<{ biography: string }>({ body: {
      is_public: f.on, ...f.vis, feed_policy: f.feed, biography: f.bio, ...(htmlMode ? { biographyHtml: f.bio } : {}),
    } });
    if (banner !== undefined) {
      const body = new FormData();
      if (banner) body.append("image", banner);
      await updateBanner(banner ? { method: "POST", body } : { method: "DELETE" });
    }
    await client.invalidateQueries({ queryKey: ["profile-public-settings"] });
    await client.invalidateQueries({ queryKey: ["public-profile"] });
    setBanner(undefined);
    setF({ ...f, bio: result.biography });
    setResetKey(key => key + 1);
    setDirty(false);
  });
  return (
    <>
      <Block title={t("Perfil público")} desc={t("Decide si otras personas pueden ver tu perfil y qué datos muestra.")}
        footer={<SaveBar dirty={dirty || banner !== undefined} busy={saver.busy} onCancel={() => { setF(init); setBanner(undefined); setDirty(false); setResetKey((k) => k + 1); }} onSave={save} />}>
        <ToggleRow label={t("Activar perfil público")} desc={f.on ? t("Tu perfil es visible para cualquier visitante.") : t("Tu perfil es privado: solo tú puedes verlo.")} checked={f.on} onChange={(v) => upd({ on: v })} />
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {f.on ? <Pill tone="success"><Eye className="size-3" aria-hidden />{t("Público")}</Pill> : <Pill><EyeOff className="size-3" aria-hidden />{t("Privado")}</Pill>}
          <Link to="/profile/$id" params={{ id: profileName(me.username, me.id) }} className="font-medium text-link underline underline-offset-4">{f.on ? t("Ver perfil público") : t("Ver vista previa privada")}</Link>
          <span className="font-mono text-xs text-muted-foreground">/profile/{profileName(me.username, me.id)}</span>
        </p>
        <fieldset disabled={!f.on} className={cn("rounded-md border px-3.5", !f.on && "opacity-60")}>
          <legend className="tx-label px-1.5">{t("Datos visibles")}</legend>
          <div className="grid divide-y sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
            {VIS.map(([k, label]) => <ToggleRow key={k} label={t(label)} checked={Boolean(f.vis[k])} disabled={!f.on} onChange={(v) => upd({ vis: { ...f.vis, [k]: v } })} />)}
          </div>
        </fieldset>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t("Portada")}</p>
          <div role="status" className="flex h-28 items-center justify-center gap-2 rounded-md border border-dashed text-sm text-muted-foreground sm:h-36">
            <ImagePlus className="size-5" aria-hidden />
            {banner ? t("Portada seleccionada") : hasSavedCover && banner !== null ? t("Portada configurada") : t("Sin portada")}
            {banner ? <span className="truncate">{banner.name}</span> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><ImagePlus aria-hidden />{t("Subir portada")}<input type="file" accept="image/*" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (file) setBanner(file); }} /></label></Button>
            <Button type="button" size="sm" variant="ghost" className="text-danger hover:text-danger" disabled={!hasCover} onClick={() => setBanner(null)}><Trash2 aria-hidden />{t("Eliminar")}</Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t("Biografía")}</p>
          {canEditHtml && canEditBiography ? <Button type="button" size="sm" variant="outline" aria-pressed={htmlMode} onClick={() => setHtmlMode(!htmlMode)}>HTML</Button> : null}
          {htmlMode ? <textarea aria-label="HTML" className="w-full rounded border bg-background p-2 font-mono" rows={8} maxLength={30000} value={f.bio} onChange={event => upd({ bio: event.target.value })} />
            : <BioEditor key={resetKey} initial={f.bio} onChange={(html) => upd({ bio: html })} disabled={saver.busy || !canEditBiography} />}
          <p className="text-xs text-muted-foreground">{t("Se publica con los mismos estilos que los artículos.")}</p>
        </div>

        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="set-feed">{t("Quién puede publicar en tu feed")}</Label>
          <Select value={f.feed} onValueChange={(v) => upd({ feed: v })}>
            <SelectTrigger id="set-feed" className="bg-card"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="everyone">{t("Cualquier usuario con sesión")}</SelectItem><SelectItem value="following">{t("Solo mis seguidores")}</SelectItem><SelectItem value="nobody">{t("Solo yo")}</SelectItem></SelectContent>
          </Select>
        </div>
      </Block>
    </>
  );
}

/* ---------- /settings/notifications ---------- */
export function NotificationsSection() {
  const t = useT();
  const client = useQueryClient();
  const saver = useSaver();
  const profile = useAccount().data?.profile;
  const [edits, setEdits] = useState<NotificationPreferences>({});
  const initial = (key: keyof NotificationPreferences) => profile?.[key] ?? true;
  const dirty = notificationOptions.some(([key]) => edits[key] !== undefined && edits[key] !== initial(key));
  const save = () => void saver.save(async () => {
    await saveNotifications({ body: Object.fromEntries(notificationOptions
      .map(([key]) => [key, edits[key]] as const)
      .filter(([key, value]) => value !== undefined && value !== initial(key))) });
    await client.invalidateQueries({ queryKey: ["profile-account"] });
    setEdits({});
  });
  return <Block title={t("Notificaciones por correo")} desc={t("Elige qué avisos quieres recibir en tu correo.")} footer={<SaveBar dirty={dirty} busy={saver.busy} onCancel={() => setEdits({})} onSave={save} />}>
    <div className="divide-y">
      {notificationOptions.map(([key, label, desc]) => <ToggleRow key={key} label={t(label)} desc={t(desc)}
        checked={edits[key] ?? initial(key)} onChange={value => setEdits(previous => ({ ...previous, [key]: value }))} disabled={!profile || saver.busy} />)}
    </div>
  </Block>;
}

/* ---------- /settings/connections ---------- */
export function ConnectionsSection() {
  const canLink = useAccountPermission("connections");
  const t = useT();
  const client = useQueryClient();
  const providers = useAccount().data?.connections || [];
  const [ask, setAsk] = useState<{ id: string; name: string; link: boolean } | null>(null);
  return (
    <Block title={t("Conexiones")} desc={t("Vincula proveedores externos para iniciar sesión con ellos.")}>
      {providers.length === 0 ? (
        <EmptyState title={t("No hay proveedores configurados")} text={t("El administrador del sitio aún no ha activado el acceso con cuentas externas.")} />
      ) : (
        <ul className="grid gap-3">
          {providers.map(({ provider: p, linked, name }) => {
            const identity = linked?.displayName;
            const as = identity && (p === "discord" || p === "github") ? "@" + identity.replace(/^@/, "") : identity;
            const [linkedPrefix, linkedSuffix] = t("Conectado como {name}").split("{name}");
            return (
              <li key={p} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-md border p-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <span className="flex size-10 items-center justify-center rounded-md border bg-background"><ProviderIcon id={p} className="size-5" /></span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{name}{linked ? <Pill tone="success"><Check className="size-3" aria-hidden />{t("Conectado")}</Pill> : <Pill>{t("Disponible")}</Pill>}</p>
                  <p className="text-sm text-muted-foreground">{as ? <>{linkedPrefix}<strong className="font-semibold">{as}</strong>{linkedSuffix}</> : t("Sin vincular")}</p>
                </div>
                <Button type="button" size="sm" variant={linked ? "outline" : "default"} className={cn("col-span-2 sm:col-span-1", linked && "text-danger hover:text-danger")} disabled={!linked && !canLink} onClick={() => setAsk({ id: p, name, link: !linked })}>
                  {linked ? t("Desvincular") : <><Plug aria-hidden />{t("Vincular")}</>}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <PasswordDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)} destructive={ask ? !ask.link : false}
        title={ask?.link ? `${t("Vincular")} ${ask.name}` : `${t("Desvincular")} ${ask?.name ?? ""}`}
        description={ask?.link ? t("Confirma tu contraseña para vincular esta cuenta.") : t("Ya no podrás iniciar sesión con esta cuenta.")}
        confirmLabel={ask?.link ? t("Vincular") : t("Desvincular")}
        onConfirm={async password => {
          if (!ask) return;
          if (ask.link) {
            const { url } = await linkProvider<{ url: string }>(ask.id, { body: { password } });
            const target = safeLink(url, ["https:"]);
            if (!target.startsWith("https://")) throw new Error("No se pudo completar la solicitud.");
            location.assign(target);
            return;
          }
          await unlinkProvider(ask.id, { body: { password } });
          await client.invalidateQueries({ queryKey: ["profile-account"] });
          toast.success(t("Cuenta desvinculada."));
        }} />
    </Block>
  );
}

export function PasswordSection() {
  const { t, refreshSession } = usePrefs();
  const client = useQueryClient();
  const saver = useSaver();
  const [pw, setPw] = useState({ cur: "", next: "", again: "" });
  const [pwErr, setPwErr] = useState<Record<string, string>>({});
  const captcha = useCaptcha();
  const [attempt, setAttempt] = useState(0);
  const savePw = () => {
    const n: Record<string, string> = {};
    if (!pw.cur) n["cur"] = t("Escribe tu contraseña actual.");
    if (!passwordValid(pw.next)) n["next"] = t("La contraseña no cumple los requisitos.");
    if (pw.next !== pw.again || !pw.again) n["again"] = t("Las contraseñas no coinciden.");
    setPwErr(n);
    if (Object.keys(n).length) return;
    void saver.save(async () => {
      try {
        await changePassword({ body: { password: pw.next, currentPassword: pw.cur, captchaToken: await captcha.getToken("change") } });
        setPw({ cur: "", next: "", again: "" });
        await refreshSession();
        await client.invalidateQueries({ queryKey: ["profile-account"] });
      } finally { setAttempt(count => count + 1); }
    }, t("Contraseña actualizada."));
  };
  const pwDirty = !!(pw.cur || pw.next || pw.again);

  return (
    <Block title={t("Contraseña")} desc={t("Usa una contraseña larga que no repitas en otros sitios.")} footer={<SaveBar dirty={pwDirty} busy={saver.busy} label={t("Cambiar contraseña")} onCancel={() => { setPw({ cur: "", next: "", again: "" }); setPwErr({}); }} onSave={savePw} />}>
      <div className="max-w-sm space-y-4">
        <PasswordField label={t("Contraseña actual")} value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} error={pwErr["cur"]} autoComplete="current-password" />
        <PasswordField label={t("Nueva contraseña")} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} error={pwErr["next"]} autoComplete="new-password" />
        <PasswordRules value={pw.next} />
        <PasswordField label={t("Confirmar contraseña")} value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} error={pwErr["again"]} autoComplete="new-password" />
        <CaptchaWidget captcha={captcha} attempt={attempt} />
      </div>
    </Block>
  );
}

/* ---------- /settings/security ---------- */
type Passkey = { id: string; name: string; created_at: string; last_used_at?: string };

export function SecuritySection() {
  const canEnableTwoFactor = useAccountPermission("two_factor");
  const canAddPasskey = useAccountPermission("passkeys");
  const { t, lang, refreshSession, timeZone } = usePrefs();
  const account = useAccount();
  const client = useQueryClient();
  const saver = useSaver();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const tfa = account.data?.user["twoFactorEnabled"] ? "on" : setup ? "setup" : "off";
  const [code, setCode] = useState("");
  const [codeErr, setCodeErr] = useState<string | undefined>();
  const [codes, setCodes] = useState<string[]>([]);
  const [showCodes, setShowCodes] = useState(false);
  const [ask, setAsk] = useState<null | "off" | "regen" | "addkey" | { del: string }>(null);
  const keyQuery = useQuery({ queryKey: ["profile-passkeys"], queryFn: () => listPasskeys<{ available: boolean; passkeys: Passkey[] }>() });
  const keys = keyQuery.data?.passkeys || [];
  const [naming, setNaming] = useState(false);
  const [keyName, setKeyName] = useState("");
  const unsupported = !keyQuery.data?.available || !window.PublicKeyCredential?.parseCreationOptionsFromJSON;
  const refresh = async () => {
    await refreshSession();
    await client.invalidateQueries({ queryKey: ["profile-account"] });
  };
  const secret = setup?.secret || "";
  const start = () => void saver.save(async () => {
    setSetup(await setupSecondFactor());
    setCode("");
  }, t("Escanea el código con tu aplicación de autenticación o introduce la clave manualmente."));
  return (
    <>
      <Block title={t("Verificación en dos pasos (2FA)")} desc={t("Añade un código de tu aplicación de autenticación al iniciar sesión.")}>
        <p className="flex flex-wrap items-center gap-2 text-sm">{t("Estado")}: {tfa === "on" ? <Pill tone="success"><ShieldCheck className="size-3" aria-hidden />{t("Activa")}</Pill> : tfa === "setup" ? <Pill tone="warning">{t("Configuración pendiente")}</Pill> : <Pill>{t("Desactivada")}</Pill>}</p>
        {tfa === "off" ? <Button type="button" size="sm" disabled={saver.busy || !canEnableTwoFactor} onClick={start}><ShieldCheck aria-hidden />{t("Activar 2FA")}</Button> : null}
        {tfa === "setup" ? (
          <div className="mx-auto flex max-w-sm flex-col items-center gap-4 rounded-md border p-5 text-center">
            {setup?.qr.startsWith("data:image/png;base64,") ? <img src={setup.qr} alt={t("Código QR")} className="size-40 rounded-md border bg-card p-2" /> : null}
            <p className="text-sm text-muted-foreground">{t("Escanea el código con tu aplicación de autenticación o introduce la clave manualmente.")}</p>
            <div className="flex max-w-full items-center gap-2 rounded-md border bg-background py-1.5 pr-1.5 pl-3"><code className="min-w-0 font-mono text-sm break-all">{secret}</code><CopyButton text={secret.replace(/ /g, "")} label={t("Copiar clave manual")} /></div>
            <form noValidate className="w-full space-y-3" onSubmit={async e => {
              e.preventDefault();
              if (code.length < 6) { setCodeErr(t("Escribe los seis dígitos.")); return; }
              try {
                const result = await activateSecondFactor<{ codes: string[] }>({ body: { code } });
                setSetup(null); setCodes(result.codes); setShowCodes(true); setCodeErr(undefined);
                await refresh();
                toast.success(t("2FA activada. Guarda tus códigos de respaldo."));
              } catch (error) { setCodeErr(t(error instanceof Error ? error.message : "No se pudo completar la solicitud.")); }
            }}>
              <CodeInput value={code} onChange={(v) => { setCode(v); setCodeErr(undefined); }} invalid={!!codeErr} label={t("Código de seis dígitos")} />
              {codeErr ? <p role="alert" className="flex items-center justify-center gap-1.5 text-xs text-danger"><AlertCircle className="size-3.5" aria-hidden />{codeErr}</p> : null}
              <div className="flex justify-center gap-2"><Button type="button" size="sm" variant="outline" onClick={() => { setSetup(null); setCode(""); setCodeErr(undefined); }}>{t("Cancelar")}</Button><Button type="submit" size="sm">{t("Confirmar y activar")}</Button></div>
            </form>
          </div>
        ) : null}
        {tfa === "on" ? (
          <>
            <div className="rounded-md border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
                <p className="text-sm font-medium">{t("Códigos de respaldo")}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="ghost" disabled={!codes.length} onClick={() => setShowCodes((s) => !s)} aria-expanded={showCodes}>{showCodes ? <><EyeOff aria-hidden />{t("Ocultar")}</> : <><Eye aria-hidden />{t("Ver")}</>}</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={!codes.length} onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([codes.join("\n")], { type: "text/plain" })); a.download = "txwiki-codigos-de-respaldo.txt"; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 0); toast.success(t("Códigos guardados en un archivo.")); }}><Download aria-hidden />{t("Guardar")}</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAsk("regen")}><RefreshCw aria-hidden />{t("Regenerar")}</Button>
                </div>
              </div>
              {showCodes ? (
                <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 p-3.5 font-mono text-sm sm:grid-cols-4">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
              ) : (
                <p className="p-3.5 text-sm text-muted-foreground">{t("Tienes 8 códigos de un solo uso. Guárdalos en un lugar seguro.")}</p>
              )}
            </div>
            <Button type="button" size="sm" variant="outline" className="text-danger hover:text-danger" onClick={() => setAsk("off")}>{t("Desactivar 2FA")}</Button>
          </>
        ) : null}
      </Block>

      <Block title={t("Llaves de acceso")} desc={t("Inicia sesión con tu huella, tu rostro o una llave de seguridad.")}>
        {unsupported ? (
          <div role="status" className="flex items-start gap-2.5 rounded-md border border-warning/35 bg-warning-soft px-3 py-2.5 text-sm text-warning"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /><p>{t("Este navegador o dispositivo no es compatible con llaves de acceso. Puedes gestionar las existentes, pero no añadir nuevas desde aquí.")}</p></div>
        ) : null}
        {keys.length === 0 ? (
          <EmptyState title={t("Aún no tienes llaves de acceso")} text={t("Añade una para entrar sin contraseña.")} />
        ) : (
          <ul className="divide-y rounded-md border">
            {keys.map((k) => (
              <li key={k.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-3">
                <Fingerprint className="size-5 text-muted-foreground" aria-hidden />
                <div className="min-w-0"><p className="truncate text-sm font-medium">{k.name}</p><p className="text-xs text-muted-foreground">{t("Creada el")} {formatDate(k.created_at, lang, false, timeZone)} · {t("Último uso")}: {formatDate(k.last_used_at || "", lang, false, timeZone)}</p></div>
                <Button type="button" size="icon" variant="ghost" className="size-8 text-danger hover:text-danger" aria-label={`${t("Eliminar")} ${k.name}`} onClick={() => setAsk({ del: k.id })}><Trash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
        )}
        <Button type="button" size="sm" variant="outline" disabled={unsupported || !canAddPasskey} onClick={() => { setKeyName(""); setNaming(true); }}><KeyRound aria-hidden />{t("Añadir llave de acceso")}</Button>
        <p className="flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2.5 text-sm text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />{t("Con 2FA activa, la contraseña y el acceso con proveedores externos piden un código. Una llave de acceso válida completa el inicio de sesión sin pedir un segundo código.")}</p>
      </Block>

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{t("Añadir llave de acceso")}</DialogTitle><DialogDescription>{t("Ponle un nombre para reconocerla después.")}</DialogDescription></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); if (!keyName.trim()) return; setNaming(false); setAsk("addkey"); }}>
            <TextField wrapClass="max-w-xs" label={t("Nombre de la llave")} value={keyName} onChange={(e) => setKeyName(e.target.value)} maxLength={64} autoFocus />
            <DialogFooter className="mt-5 gap-2 sm:space-x-0"><Button type="button" size="sm" variant="outline" onClick={() => setNaming(false)}>{t("Cancelar")}</Button><Button type="submit" size="sm" disabled={!keyName.trim()}>{t("Continuar")}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <PasswordDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)} destructive={ask === "off" || (typeof ask === "object" && ask !== null)}
        title={ask === "off" ? t("Desactivar 2FA") : ask === "regen" ? t("Regenerar códigos de respaldo") : ask === "addkey" ? t("Confirma tu identidad") : t("Eliminar llave de acceso")}
        description={ask === "off" ? t("Tu cuenta quedará protegida solo por la contraseña.") : ask === "regen" ? t("Los códigos anteriores dejarán de funcionar.") : ask === "addkey" ? t("Vuelve a autenticarte para registrar la llave.") : t("Vuelve a autenticarte para eliminar la llave.")}
        confirmLabel={ask === "off" ? t("Desactivar") : ask === "regen" ? t("Regenerar") : ask === "addkey" ? t("Registrar llave") : t("Eliminar")}
        onConfirm={async password => {
          if (ask === "off") {
            await disableSecondFactor({ body: { password } });
            setCodes([]); setShowCodes(false); await refresh(); toast.success(t("2FA desactivada."));
          } else if (ask === "regen") {
            const result = await regenerateRecoveryCodes<{ codes: string[] }>({ body: { password } });
            setCodes(result.codes); setShowCodes(true); toast.success(t("Códigos regenerados."));
          } else if (ask === "addkey") {
            await registerPasskey(password, keyName.trim());
            await client.invalidateQueries({ queryKey: ["profile-passkeys"] });
            toast.success(t("Llave de acceso añadida."));
          } else if (ask) {
            await deletePasskey(ask.del, { body: { password } });
            await client.invalidateQueries({ queryKey: ["profile-passkeys"] });
            toast.success(t("Llave de acceso eliminada."));
          }
        }} />
    </>
  );
}

export function SettingsSkeleton() {
  return (
    <div role="status" aria-label="Cargando" className="space-y-4">
      {[0, 1].map((i) => (
        <div key={i} className="rounded-lg border bg-card">
          <div className="space-y-2 border-b px-5 py-3"><div className="tx-skel h-4 w-40" /><div className="tx-skel h-3 w-64 max-w-full" /></div>
          <div className="space-y-4 px-5 py-4"><div className="flex items-center gap-4"><div className="tx-skel size-16 rounded-full!" /><div className="flex-1 space-y-2"><div className="tx-skel h-4 w-1/3" /><div className="tx-skel h-3 w-1/4" /></div></div><div className="tx-skel h-9" /><div className="tx-skel h-9" /></div>
        </div>
      ))}
    </div>
  );
}
