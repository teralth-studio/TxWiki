import { useLiveCaptcha } from "@/components/auth/live-captcha";
import { useQuery } from "@tanstack/react-query";
import { api } from "@wiki-client/api";
import {
  readAccount, saveAccount, changePassword, requestEmailChange, confirmProfileEmail, updateAvatar, readPublicSettings, savePublicSettings, updateBanner,
  saveNotifications, linkProvider, unlinkProvider, listPasskeys, deletePasskey,
  setupSecondFactor, activateSecondFactor, disableSecondFactor, regenerateRecoveryCodes,
} from "@wiki-client/endpoints";
import { canRegisterPasskey, registerPasskey } from "@wiki-client/webauthn";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, Check, Download, Eye, EyeOff, ExternalLink, Fingerprint, ImagePlus, Info, KeyRound, Lock, MailCheck, Plug, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, usePrefs, useT, useViewState } from "@/lib/prefs";
import type { Lang } from "@/lib/i18n";
import { profileBannerUrl, profileImageTypes, useRasterPreview } from "@/lib/profile-images";
import { RasterPreviewCanvas } from "@/components/common/raster-preview-canvas";
import { SITE } from "@/data/site";
import type { User, Visibility } from "@/data/users";
import { CopyButton, EmptyState, ErrorState, PasswordDialog, PasswordField, Pill, RoleBadge, Spinner, TextField, UserAvatar } from "@/components/common/ui";
import { PROVIDER_NAME, ProviderIcon, type OAuthBrand } from "@/components/common/icons";
import { Captcha, CodeInput, PasswordRules, passwordValid } from "@/components/auth/screens";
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
    save: (operation: () => Promise<unknown>, done?: () => void, msg?: string) => {
      setBusy(true);
      void operation().then(() => { done?.(); toast.success(msg ?? t("Cambios guardados.")); })
        .catch(error => toast.error(error instanceof Error ? error.message : String(error)))
        .finally(() => setBusy(false));
    },
  };
}
type AccountData = {
  profile: { fullName?: string; preferredLanguage?: Lang; timeZone?: string; usernameChangeAvailableAt?: number;
    loginNotifications?: boolean; followerNotifications?: boolean; feedPostNotifications?: boolean; feedReplyNotifications?: boolean };
  timeZones: string[];
  connections: (OAuthBrand & { provider: string; name: string; linked: { displayName: string } | null })[];
};
function useAccountData() {
  return useQuery({ queryKey: ["account-details"], queryFn: ({signal}) => readAccount<AccountData>({signal}), retry: false });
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
const useMe = (): User => {
  const { me } = usePrefs();
  if (!me) throw new Error("Settings need a signed-in user");
  return me;
};

/* ---------- /settings/summary ---------- */
export function SummarySection() {
  const { t, lang, languages, timeZone } = usePrefs();
  const me = useMe();
  const rows: [string, ReactNode][] = [
    [t("Usuario"), <span key="u" className="font-mono text-[0.9em]">@{me.username}</span>],
    [t("Nombre"), me.name],
    [t("Correo electrónico"), me.email],
    [t("Miembro desde"), me.joined ? formatDate(me.joined,lang,false,timeZone) : "—"],
    [t("Idioma"), languages.find((l) => l.code === lang)?.name],
    [t("Autenticación"), <span key="a" className="flex flex-wrap gap-1.5"><Pill>{t(me.twoFactorEnabled ? "2FA activa" : "Desactivada")}</Pill><Pill>{t("Contraseña")}</Pill></span>],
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
        <Button asChild size="sm" variant="outline"><Link to="/profile/$id" params={{ id: me.id }}><ExternalLink aria-hidden />{t("Ver perfil público")}</Link></Button>
        <Button asChild size="sm" variant="outline"><Link to="/settings/$section" params={{ section: "security" }}><Lock aria-hidden />{t("Seguridad")}</Link></Button>
      </div>
    </Block>
  );
}

/* ---------- /settings/settings ---------- */
export function AccountSection() {
  const account = useAccountData();
  if (account.isPending) return <SettingsSkeleton />;
  if (account.isError && !account.data) return <ErrorState text={account.error.message} />;
  return <AccountForm account={account} />;
}

function AccountForm({account}: {account: ReturnType<typeof useAccountData>}) {
  const { t, lang, languages, timeZone, setLang, refreshSession } = usePrefs();
  const [upload, setUpload] = useState<File>();
  const [zone, setZone] = useState(account.data?.profile.timeZone || "");
  const me = useMe();
  const state = useViewState();
  const availableAt=account.data?.profile.usernameChangeAvailableAt || 0;
  const locked=availableAt>Date.now();
  const saver = useSaver();
  const [removePhoto, setRemovePhoto] = useState(false);
  const photo = useRasterPreview(upload, 2 * 1024 * 1024);
  const savedName = account.data?.profile.fullName ?? "";
  const savedLanguage = languages.find(language => language.code === account.data?.profile.preferredLanguage)?.code ?? lang;
  const [f, setF] = useState({ username: me.username, name: savedName, lang: savedLanguage });
  const [err, setErr] = useState<string | undefined>();
  const dirty = upload !== undefined || zone !== (account.data?.profile.timeZone || "") || removePhoto || f.username !== me.username || f.name !== savedName || f.lang !== savedLanguage;
  useEffect(() => { setF(current => ({ ...current, name: savedName })); }, [savedName]);
  useEffect(() => { setF(current => ({ ...current, lang: savedLanguage })); }, [savedLanguage]);
  useEffect(() => { setZone(account.data?.profile.timeZone || ""); }, [account.data]);
  const reset = () => { setZone(account.data?.profile.timeZone || ""); setUpload(undefined); setRemovePhoto(false); setF({ username: me.username, name: savedName, lang: savedLanguage }); setErr(undefined); };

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
    void confirmProfileEmail({body:{token}}).then(refreshSession).catch(error => toast.error(error.message));
  }, [refreshSession]);

  return (
    <>
      <Block title={t("Perfil de la cuenta")} desc={t("Foto, nombre de usuario, nombre e idioma.")}
        footer={<SaveBar dirty={dirty} busy={saver.busy} onCancel={reset} onSave={() => {
          if (f.username.trim().length < 3) return setErr(t("Usa al menos 3 caracteres."));
          setErr(undefined);
          saver.save(async () => {
            await saveAccount({body:{username:f.username,fullName:f.name,preferredLanguage:f.lang,timeZone:zone||null}});
            if(removePhoto) await updateAvatar({method:"DELETE"});
            if(upload){const body=new FormData();body.set("avatar",upload);await updateAvatar({method:"POST",body});}
            await Promise.all([refreshSession(),account.refetch()]);
          },()=>{setLang(f.lang);setRemovePhoto(false);setUpload(undefined);});
        }} />}>
        <div className="flex flex-wrap items-center gap-4">
          {photo && "bitmap" in photo ? <RasterPreviewCanvas bitmap={photo.bitmap} alt={t("Vista previa de la foto")} className="size-16 rounded-full object-cover" /> : <UserAvatar user={me} size={64} hidePhoto={removePhoto} />}
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><ImagePlus aria-hidden />{t("Elegir foto")}<input type="file" accept={profileImageTypes} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if(file){setUpload(file);setRemovePhoto(false);} }} /></label></Button>
              <Button type="button" size="sm" variant="ghost" className="text-danger hover:text-danger" onClick={() => {setUpload(undefined);setRemovePhoto(true);}} disabled={removePhoto}><Trash2 aria-hidden />{t("Quitar")}</Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("JPG o PNG, mínimo 256 × 256 px.")}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t("Usuario")} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} disabled={locked} error={err}
            hint={locked ? `${t("Cambiaste tu usuario hace poco. Podrás cambiarlo de nuevo el")} ${formatDate(new Date(availableAt).toISOString(),lang,false,timeZone)}.` : t("Solo puedes cambiarlo una vez cada 30 días.")} />
          <TextField label={t("Nombre completo")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="space-y-1.5">
            <Label htmlFor="set-lang">{t("Idioma")}</Label>
            <Select value={f.lang} onValueChange={(v) => setF({ ...f, lang: v })}>
              <SelectTrigger id="set-lang" className="bg-card"><SelectValue /></SelectTrigger>
              <SelectContent>{languages.map((l) => <SelectItem key={l.code} value={l.code}>{l.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <label className="block space-y-1 text-sm">
          <span>{t("Zona horaria")}</span>
          <select className="w-full rounded-md border bg-card p-2" value={zone} onChange={event=>setZone(event.target.value)}>
            <option value="">{t("Predeterminada")}</option>
            {account.data?.timeZones?.map(item=><option value={item} key={item}>{item}</option>)}
          </select>
        </label>
      </Block>

      <Block title={t("Correo electrónico")} desc={t("Para cambiarlo confirmaremos tu contraseña y la nueva dirección.")}>
        <p className="text-sm">{t("Correo actual")}: <strong className="break-all">{me.email}</strong></p>
        {pending ? (
          <div role="status" className="flex items-start gap-2.5 rounded-md border border-info/35 bg-info-soft px-3 py-2.5 text-sm text-info">
            <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0 space-y-1"><p>{t("Hemos enviado un enlace de confirmación a")} <strong className="break-all">{pending}</strong>. {t("El cambio se aplicará cuando lo abras.")}</p><button type="button" className="underline underline-offset-2" onClick={() => { setPending(null); toast(t("Cambio de correo cancelado.")); }}>{t("Cancelar el cambio")}</button></div>
          </div>
        ) : (
          <form noValidate className="flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (!/^\S+@\S+\.\S+$/.test(email)) return setEmailErr(t("Escribe un correo válido.")); setEmailErr(undefined); setAsk(true); }}>
            <TextField wrapClass="min-w-0 flex-1 basis-60" label={t("Nuevo correo")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={emailErr} />
            <Button type="submit" size="sm" className="mt-[1.65rem]" disabled={!email}>{t("Cambiar correo")}</Button>
          </form>
        )}
        <PasswordDialog open={ask} onOpenChange={setAsk} title={t("Confirmar cambio de correo")} description={`${t("Nuevo correo")}: ${email}`} confirmLabel={t("Enviar confirmación")} onConfirm={async password => { await requestEmailChange({body:{email,password}}); setPending(email); setEmail(""); toast.success(t("Te hemos enviado un correo de confirmación.")); }} />
      </Block>
    </>
  );
}

/* ---------- /settings/public ---------- */
const VIS: [keyof Visibility, string][] = [["name", "Nombre"], ["email", "Correo electrónico"], ["avatar", "Avatar"], ["role", "Rol"], ["joined", "Fecha de registro"], ["lastActive", "Última actividad"], ["followers", "Seguidores"], ["activity", "Actividad"]];
export function PublicSection() {
  const t = useT();
  const me = useMe();
  const state = useViewState();
  const saver = useSaver();
  const profile = useQuery({ queryKey: ["public-profile-settings"], queryFn: ({signal})=>readPublicSettings<{settings:Record<string,unknown>}>({signal}), retry:false });
  const columns = { name:"show_name",email:"show_email",avatar:"show_avatar",role:"show_role",joined:"show_joined",lastActive:"show_presence",followers:"show_followers",activity:"show_activity" } as const;
  const init = { on: false, vis: me.visibility, cover: me.cover as string | undefined, feed: "nobody", bio: "" };
  const [f, setF] = useState(init);
  const [baseline,setBaseline]=useState(init);
  const [banner,setBanner]=useState<File|null>(null);
  const [bannerVersion,setBannerVersion]=useState(0);
  const preview = useRasterPreview(banner, 5 * 1024 * 1024);
  const cover = preview?.status === "ready" ? undefined : profileBannerUrl(f.cover, bannerVersion);
  useEffect(()=>{
    const settings=profile.data?.settings;
    if (!settings) return;
    const feed=settings["feed_policy"];
    const value={
      on:Boolean(Number(settings["is_public"])),
      vis:Object.fromEntries(Object.entries(columns).map(([key,column])=>[key,Boolean(Number(settings[column]))])) as Visibility,
      cover:typeof settings["banner"]==="string"?settings["banner"]:undefined,feed:feed==="following"?"followers":feed==="everyone"?"everyone":"nobody",
      bio:typeof settings["biography"]==="string"?settings["biography"]:"",
    };
    setF(value);setBaseline(value);setResetKey(key=>key+1);
  },[profile.data]);
  const [dirty, setDirty] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const upd = (p: Partial<typeof init>) => { setF((s) => ({ ...s, ...p })); setDirty(true); };
  return (
    <>
      <Block title={t("Perfil público")} desc={t("Decide si otras personas pueden ver tu perfil y qué datos muestra.")}
        footer={<SaveBar dirty={dirty} busy={saver.busy} onCancel={() => { setF(baseline); setBanner(null); setDirty(false); setResetKey((k) => k + 1); }} onSave={() => saver.save(async()=>{
          await savePublicSettings({body:{is_public:f.on,feed_policy:f.feed==="followers"?"following":f.feed,biography:f.bio,
            ...Object.fromEntries(Object.entries(columns).map(([key,column])=>[column,f.vis[key as keyof Visibility]]))}});
          if(banner){const body=new FormData();body.set("image",banner);await updateBanner({method:"POST",body});setBannerVersion(version=>version+1);}
          else if(baseline.cover&&!f.cover)await updateBanner({method:"DELETE"});
          await profile.refetch();
        },()=>{setBanner(null);setDirty(false);})} />}>
        <ToggleRow label={t("Activar perfil público")} desc={f.on ? t("Tu perfil es visible para cualquier visitante.") : t("Tu perfil es privado: solo tú puedes verlo.")} checked={f.on} onChange={(v) => upd({ on: v })} />
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {f.on ? <Pill tone="success"><Eye className="size-3" aria-hidden />{t("Público")}</Pill> : <Pill><EyeOff className="size-3" aria-hidden />{t("Privado")}</Pill>}
          <Link to="/profile/$id" params={{ id: me.id }} className="font-medium text-link underline underline-offset-4">{f.on ? t("Ver perfil público") : t("Ver vista previa privada")}</Link>
          <span className="font-mono text-xs text-muted-foreground">/profile/{me.id}</span>
        </p>
        <fieldset disabled={!f.on} className={cn("rounded-md border px-3.5", !f.on && "opacity-60")}>
          <legend className="tx-label px-1.5">{t("Datos visibles")}</legend>
          <div className="grid divide-y sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
            {VIS.map(([k, label]) => <ToggleRow key={k} label={t(label)} checked={f.vis[k]} disabled={!f.on} onChange={(v) => upd({ vis: { ...f.vis, [k]: v } })} />)}
          </div>
        </fieldset>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t("Portada")}</p>
          {preview && "bitmap" in preview ? <RasterPreviewCanvas bitmap={preview.bitmap} alt={t("Vista previa de la portada")} className="h-28 w-full rounded-md object-cover sm:h-36"/> : cover ? <img src={cover} alt={t("Vista previa de la portada")} className="h-28 w-full rounded-md object-cover sm:h-36"/>:
            <div className="flex h-28 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground sm:h-36">{t("Sin portada")}</div>}
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><ImagePlus aria-hidden />{t("Subir portada")}<input type="file" accept={profileImageTypes} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if(file){setBanner(file);setDirty(true);} }} /></label></Button>
            <Button type="button" size="sm" variant="ghost" className="text-danger hover:text-danger" disabled={!f.cover&&!banner} onClick={() => {setBanner(null);upd({ cover: undefined });}}><Trash2 aria-hidden />{t("Eliminar")}</Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">{t("Biografía")}</p>
          <BioEditor key={resetKey} initial={f.bio} onChange={(html) => upd({ bio: html })} loading={state === "bio-loading"} disabled={state === "bio-disabled" || saver.busy} />
          <p className="text-xs text-muted-foreground">{t("Se publica con los mismos estilos que los artículos.")}</p>
        </div>

        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="set-feed">{t("Quién puede publicar en tu feed")}</Label>
          <Select value={f.feed} onValueChange={(v) => upd({ feed: v })}>
            <SelectTrigger id="set-feed" className="bg-card"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="everyone">{t("Cualquier usuario con sesión")}</SelectItem><SelectItem value="followers">{t("Solo mis seguidores")}</SelectItem><SelectItem value="nobody">{t("Solo yo")}</SelectItem></SelectContent>
          </Select>
        </div>
      </Block>
    </>
  );
}

/* ---------- /settings/notifications ---------- */
const NOTIF = [
  ["loginNotifications", "Nuevos inicios de sesión"],
  ["followerNotifications", "Nuevos seguidores"],
  ["feedPostNotifications", "Nueva publicación en tu perfil"],
  ["feedReplyNotifications", "Respuestas"],
] as const;
export function NotificationsSection() {
  const t = useT();
  const saver=useSaver();
  const account=useAccountData();
  const [changes,setChanges]=useState<Partial<Record<typeof NOTIF[number][0],boolean>>>({});
  const dirty=Object.keys(changes).length>0;
  return <Block title={t("Notificaciones por correo")} desc={t("Elige qué avisos quieres recibir en tu correo.")}
    footer={<SaveBar dirty={dirty} busy={saver.busy} onCancel={()=>setChanges({})} onSave={()=>saver.save(async()=>{await saveNotifications({body:changes});await account.refetch();},()=>setChanges({}))}/>}>
    {NOTIF.map(([key,label])=><ToggleRow key={key} label={t(label)} disabled={!account.data}
      checked={changes[key]??account.data?.profile[key]??false} onChange={value=>setChanges({...changes,[key]:value})}/>)}
  </Block>;
}
/* ---------- /settings/connections ---------- */
export function ConnectionsSection() {
  const t = useT();
  const state = useViewState();
  const account=useAccountData();
  const [ask, setAsk] = useState<{ id: string; link: boolean } | null>(null);
  const providers = state === "empty" ? [] : account.data?.connections || [];
  return (
    <Block title={t("Conexiones")} desc={t("Vincula proveedores externos para iniciar sesión con ellos.")}>
      {providers.length === 0 ? (
        <EmptyState title={t("No hay proveedores configurados")} text={t("El administrador del sitio aún no ha activado el acceso con cuentas externas.")} />
      ) : (
        <ul className="grid gap-3">
          {providers.map(connection => {
            const p=connection.provider;
            const as=connection.linked?.displayName;
            return (
              <li key={p} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-md border p-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <span className="flex size-10 items-center justify-center rounded-md border bg-background"><ProviderIcon id={p} logo={connection.logo ?? ""} icon={connection.icon ?? ""} className="size-5" /></span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{connection.name}{as ? <Pill tone="success"><Check className="size-3" aria-hidden />{t("Conectado")}</Pill> : <Pill>{t("Disponible")}</Pill>}</p>
                  <p className="text-sm text-muted-foreground">{as ? <>{t("Conectado como")} <strong className="break-all text-foreground">{as}</strong></> : t("Sin vincular")}</p>
                </div>
                <Button type="button" size="sm" variant={as ? "outline" : "default"} className={cn("col-span-2 sm:col-span-1", as && "text-danger hover:text-danger")} onClick={() => setAsk({ id: p, link: !as })}>
                  {as ? t("Desvincular") : <><Plug aria-hidden />{t("Vincular")}</>}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <PasswordDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)} destructive={ask ? !ask.link : false}
        title={ask?.link ? `${t("Vincular")} ${PROVIDER_NAME[ask.id] ?? ""}` : `${t("Desvincular")} ${PROVIDER_NAME[ask?.id ?? ""] ?? ""}`}
        description={ask?.link ? t("Confirma tu contraseña para vincular esta cuenta.") : t("Ya no podrás iniciar sesión con esta cuenta.")}
        confirmLabel={ask?.link ? t("Vincular") : t("Desvincular")}
        onConfirm={async password => {
          if (!ask) return;
          if (ask.link) {
            const {url}=await linkProvider<{url:string}>(ask.id,{body:{password}});
            window.location.assign(url);
          } else {
            await unlinkProvider(ask.id,{body:{password}});
            await account.refetch();
            toast.success(t("Cuenta desvinculada."));
          }
        }} />
    </Block>
  );
}

/* ---------- /settings/security ---------- */
type Passkey = { id: string; name: string; created: string; used: string };

export function PasswordSection() {
  const t=useT();
  const saver=useSaver();
  const challenge=useLiveCaptcha();
  const [pw, setPw] = useState({ cur: "", next: "", again: "" });
  const [pwErr, setPwErr] = useState<Record<string, string>>({});
  const savePw = () => {
    const n: Record<string, string> = {};
    if (!pw.cur) n["cur"] = t("Escribe tu contraseña actual.");
    if (!passwordValid(pw.next)) n["next"] = t("La contraseña no cumple los requisitos.");
    if (pw.next !== pw.again || !pw.again) n["again"] = t("Las contraseñas no coinciden.");
    setPwErr(n);
    if (Object.keys(n).length) return;
    saver.save(async () => changePassword({body:{currentPassword:pw.cur,password:pw.next,captchaToken:await challenge.get("change")}}),() => setPw({ cur: "", next: "", again: "" }),t("Contraseña actualizada."));
  };
  const pwDirty = !!(pw.cur || pw.next || pw.again);

  return <Block title={t("Contraseña")} desc={t("Usa una contraseña larga que no repitas en otros sitios.")} footer={<SaveBar dirty={pwDirty} busy={saver.busy} label={t("Cambiar contraseña")} onCancel={() => { setPw({ cur: "", next: "", again: "" }); setPwErr({}); }} onSave={savePw} />}>
        <div className="max-w-sm space-y-4">
          <PasswordField label={t("Contraseña actual")} value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} error={pwErr["cur"]} autoComplete="current-password" />
          <PasswordField label={t("Nueva contraseña")} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} error={pwErr["next"]} autoComplete="new-password" />
          <PasswordRules value={pw.next} />
          <PasswordField label={t("Confirmar contraseña")} value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} error={pwErr["again"]} autoComplete="new-password" />
          {challenge.view}
        </div>
      </Block>;
}

export function SecuritySection() {
  const { t, lang,timeZone } = usePrefs();
  const state = useViewState();
  const saver = useSaver();
  // 2FA
  const me=useMe();
  const {refreshSession}=usePrefs();
  const [tfa,setTfa]=useState<"off"|"setup"|"on">(me.twoFactorEnabled?"on":"off");
  const [setup,setSetup]=useState<{secret:string;qr:string}>();
  const keyQuery=useQuery({queryKey:["profile-passkeys"],queryFn:({signal})=>listPasskeys<{available:boolean;passkeys:{id:string;name:string;created_at:string;last_used_at?:string}[]}>({signal}),retry:false});
  const [code, setCode] = useState("");
  const [codeErr, setCodeErr] = useState<string | undefined>();
  const [codes, setCodes] = useState<string[]>([]);
  const [showCodes, setShowCodes] = useState(false);
  const [ask, setAsk] = useState<null | "off" | "regen" | "addkey" | { del: string }>(null);
  // passkeys
  const keys=keyQuery.data?.passkeys.map(key=>({id:String(key.id),name:key.name,created:key.created_at,used:key.last_used_at}))||[];
  const [naming, setNaming] = useState(false);
  const [keyName, setKeyName] = useState("");
  const unsupported = state === "unsupported" || !canRegisterPasskey() || keyQuery.data?.available === false;
  const secret = setup?.secret || "";

  return (
    <>
      <Block title={t("Verificación en dos pasos (2FA)")} desc={t("Añade un código de tu aplicación de autenticación al iniciar sesión.")}>
        <p className="flex flex-wrap items-center gap-2 text-sm">{t("Estado")}: {tfa === "on" ? <Pill tone="success"><ShieldCheck className="size-3" aria-hidden />{t("Activa")}</Pill> : tfa === "setup" ? <Pill tone="warning">{t("Configuración pendiente")}</Pill> : <Pill>{t("Desactivada")}</Pill>}</p>
        {tfa === "off" ? <Button type="button" size="sm" onClick={() => { void setupSecondFactor<{secret:string;qr:string}>().then(value=>{setSetup(value);setTfa("setup");setCode("");}).catch(error=>toast.error(error.message)); }}><ShieldCheck aria-hidden />{t("Activar 2FA")}</Button> : null}
        {tfa === "setup" ? (
          <div className="mx-auto flex max-w-sm flex-col items-center gap-4 rounded-md border p-5 text-center">
            {setup?.qr && <img src={setup.qr} alt={t("Código QR")} className="size-40 rounded-md border" />}
            <p className="text-sm text-muted-foreground">{t("Escanea el código con tu aplicación de autenticación o introduce la clave manualmente.")}</p>
            <div className="flex max-w-full items-center gap-2 rounded-md border bg-background py-1.5 pr-1.5 pl-3"><code className="min-w-0 font-mono text-sm break-all">{secret}</code><CopyButton text={secret.replace(/ /g, "")} label={t("Copiar clave manual")} /></div>
            <form noValidate className="w-full space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.length < 6) return setCodeErr(t("Escribe los seis dígitos.")); void activateSecondFactor<{codes:string[]}>({body:{code}}).then(async value=>{setCodes(value.codes);setSetup(undefined);setCode("");setTfa("on");setShowCodes(true);await refreshSession();}).catch(error=>setCodeErr(error.message)); }}>
              <CodeInput value={code} onChange={(v) => { setCode(v); setCodeErr(undefined); }} invalid={!!codeErr} label={t("Código de seis dígitos")} />
              {codeErr ? <p role="alert" className="flex items-center justify-center gap-1.5 text-xs text-danger"><AlertCircle className="size-3.5" aria-hidden />{codeErr}</p> : null}
              <div className="flex justify-center gap-2"><Button type="button" size="sm" variant="outline" onClick={() => setTfa("off")}>{t("Cancelar")}</Button><Button type="submit" size="sm">{t("Confirmar y activar")}</Button></div>
            </form>
          </div>
        ) : null}
        {tfa === "on" ? (
          <>
            <div className="rounded-md border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
                <p className="text-sm font-medium">{t("Códigos de respaldo")}</p>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setShowCodes((s) => !s)} disabled={!codes.length} aria-expanded={showCodes}>{showCodes ? <><EyeOff aria-hidden />{t("Ocultar")}</> : <><Eye aria-hidden />{t("Ver")}</>}</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={!codes.length} onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([codes.join("\n")], { type: "text/plain" })); a.download = "txwiki-codigos-de-respaldo.txt"; a.click(); toast.success(t("Códigos guardados en un archivo.")); }}><Download aria-hidden />{t("Guardar")}</Button>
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
                <div className="min-w-0"><p className="truncate text-sm font-medium">{k.name}</p><p className="text-xs text-muted-foreground">{t("Creada el")} {formatDate(k.created, lang)} · {t("Último uso")}: {k.used ? formatDate(k.used, lang) : "—"}</p></div>
                <Button type="button" size="icon" variant="ghost" className="size-8 text-danger hover:text-danger" aria-label={`${t("Eliminar")} ${k.name}`} onClick={() => setAsk({ del: k.id })}><Trash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
        )}
        <Button type="button" size="sm" variant="outline" disabled={unsupported} onClick={() => { setKeyName(""); setNaming(true); }}><KeyRound aria-hidden />{t("Añadir llave de acceso")}</Button>
        <p className="flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2.5 text-sm text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />{t("Con 2FA activa, la contraseña y el acceso con proveedores externos piden un código. Una llave de acceso válida completa el inicio de sesión sin pedir un segundo código.")}</p>
      </Block>

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{t("Añadir llave de acceso")}</DialogTitle><DialogDescription>{t("Ponle un nombre para reconocerla después.")}</DialogDescription></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); if (!keyName.trim()) return; setNaming(false); setAsk("addkey"); }}>
            <TextField wrapClass="max-w-xs" label={t("Nombre de la llave")} value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="iPhone de Marta" autoFocus />
            <DialogFooter className="mt-5 gap-2 sm:space-x-0"><Button type="button" size="sm" variant="outline" onClick={() => setNaming(false)}>{t("Cancelar")}</Button><Button type="submit" size="sm" disabled={!keyName.trim()}>{t("Continuar")}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <PasswordDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)} destructive={ask === "off" || (typeof ask === "object" && ask !== null)}
        title={ask === "off" ? t("Desactivar 2FA") : ask === "regen" ? t("Regenerar códigos de respaldo") : ask === "addkey" ? t("Confirma tu identidad") : t("Eliminar llave de acceso")}
        description={ask === "off" ? t("Tu cuenta quedará protegida solo por la contraseña.") : ask === "regen" ? t("Los códigos anteriores dejarán de funcionar.") : ask === "addkey" ? t("Vuelve a autenticarte para registrar la llave.") : t("Vuelve a autenticarte para eliminar la llave.")}
        confirmLabel={ask === "off" ? t("Desactivar") : ask === "regen" ? t("Regenerar") : ask === "addkey" ? t("Registrar llave") : t("Eliminar")}
        onConfirm={async password => {
          if (ask === "off") { await disableSecondFactor({body:{password}});setTfa("off");setCodes([]);await refreshSession(); }
          else if (ask === "regen") { const result=await regenerateRecoveryCodes<{codes:string[]}>({body:{password}});setCodes(result.codes);setShowCodes(true); }
          else if (ask === "addkey") { await registerPasskey(password,keyName.trim());await keyQuery.refetch(); }
          else if (ask) { await deletePasskey(ask.del,{body:{password}});await keyQuery.refetch(); }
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
