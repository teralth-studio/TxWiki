import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, EyeOff, FilePen, FilePlus, MessageSquare, PenLine, Reply, Trash2, UserPlus, UserX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, usePrefs, useT, useViewState } from "@/lib/prefs";
import { profileName, toUser, type Post, type User } from "@/data/users";
import { EmptyState, ErrorState, PageLink, RoleBadge, Spinner, UserAvatar } from "@/components/common/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@wiki-client/api";
import { readPublicProfile, setFollowing, readProfilePage, publishFeedMessage, deleteFeedMessage } from "@wiki-client/endpoints";
import { PublishedHtml } from "@/content/published";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export const TABS = [
  { tab: "", label: "Perfil" },
  { tab: "posts", label: "Publicaciones" },
  { tab: "activity", label: "Actividad" },
  { tab: "followers", label: "Seguidores" },
  { tab: "following", label: "Seguidos" },
] as const;

export function useProfile(id: string) {
  const { me, ready } = usePrefs();
  const eligible = /^@?[\p{L}\p{N}_-]{1,60}$/u.test(id);
  const query = useQuery({
    queryKey: ["public-profile", id],
    enabled: ready && eligible,
    queryFn: () => readPublicProfile<{ profile: Record<string, unknown> }>(id),
    retry: false,
  });
  const user = query.data ? toUser(query.data.profile) : undefined;
  const own = Boolean(user?.isOwner || me?.id === id);
  return {
    user, own, available: Boolean(user), ownerPreview: Boolean(own && user && !user.publicProfile),
    loading: !ready || query.isPending && eligible,
    failed: Boolean(query.error && !(query.error instanceof ApiError && [403, 404].includes(query.error.status))),
  };
}
function FollowButton({ user, small }: { user: User; small?: boolean }) {
  const { t, me } = usePrefs();
  const client = useQueryClient();
  const [on, setOn] = useState(Boolean(user.isFollowing));
  const [busy, setBusy] = useState(false);
  if (!me) return <Button asChild size="sm" variant="outline"><Link to="/login"><UserPlus aria-hidden />{t("Inicia sesión para seguir")}</Link></Button>;
  if (me.id === user.id) return null;
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setFollowing(user.id, { method: on ? "DELETE" : "POST" });
      setOn(!on);
      await client.invalidateQueries({ queryKey: ["public-profile"] });
      toast.success(on ? t("Has dejado de seguir a {n}.", { n: user.name }) : t("Ahora sigues a {n}.", { n: user.name }));
    } catch { toast.error(t("No se pudo completar la solicitud.")); }
    finally { setBusy(false); }
  };
  return (
    <Button type="button" size="sm" variant={on ? "outline" : "default"} aria-pressed={on} disabled={busy} className={cn(small && "h-7 px-2.5 text-xs")} onClick={() => void toggle()}>
      {on ? t("Dejar de seguir") : <><UserPlus aria-hidden />{t("Seguir")}</>}
    </Button>
  );
}

export function ProfileUnavailable() {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full border bg-muted text-muted-foreground"><UserX className="size-6" aria-hidden /></span>
      <h1 className="text-lg font-semibold">{t("Perfil no disponible")}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t("Este perfil no existe o su propietario lo mantiene privado.")}</p>
      <Button asChild size="sm" variant="outline"><Link to="/">{t("Volver")}</Link></Button>
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Cargando">
      <div className="tx-skel h-28 rounded-b-none! sm:h-40" />
      <div className="rounded-b-lg border border-t-0 bg-card px-4 pb-4 sm:px-6">
        <div className="tx-skel -mt-10 size-20 rounded-full! ring-4 ring-card sm:size-24" />
        <div className="mt-3 space-y-2"><div className="tx-skel h-6 w-48" /><div className="tx-skel h-4 w-32" /></div>
      </div>
      <div className="mt-4 flex gap-2 border-b pb-2">{[64, 96, 72, 84, 70].map((w) => <div key={w} className="tx-skel h-7" style={{ width: w }} />)}</div>
      <div className="mt-5 space-y-3"><div className="tx-skel h-4 w-11/12" /><div className="tx-skel h-4 w-4/5" /><div className="tx-skel h-4 w-3/5" /></div>
    </div>
  );
}

export function ProfileHeader({ user, own, ownerPreview }: { user: User; own: boolean; ownerPreview: boolean }) {
  const { t, lang, timeZone } = usePrefs();
  const v = own ? { ...user.visibility, name: true, avatar: true } : user.visibility;
  return (
    <>
      {ownerPreview ? (
        <p role="status" className="mb-3 flex items-start gap-2 rounded-md border border-warning/35 bg-warning-soft px-3 py-2 text-sm text-warning"><EyeOff className="mt-0.5 size-4 shrink-0" aria-hidden /><span><strong>{t("Vista previa privada.")}</strong> {t("Tu perfil está oculto: solo tú puedes ver esta página.")}</span></p>
      ) : null}
      <div className="overflow-hidden rounded-lg border bg-card">
        {user.banner ? <img src={user.banner} alt="" className="h-28 w-full object-cover sm:h-40" /> : <div className="h-14 border-b bg-muted/50 sm:h-16" aria-hidden />}
        <div className="px-4 pb-4 sm:px-6">
          <div className="flex items-end justify-between gap-3">
            <UserAvatar user={user} size={88} hidePhoto={!v.avatar} className="-mt-10 ring-4 ring-card" />
            <div className="pb-1">{own ? <Button asChild size="sm" variant="outline"><Link to="/settings/$section" params={{ section: "public" }}><PenLine aria-hidden />{t("Editar perfil")}</Link></Button> : <FollowButton user={user} />}</div>
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight break-words">{v.name ? user.name : `@${user.username}`}</h1>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground"><span className="break-all">@{user.username}</span>{v.role ? <RoleBadge role={user.role} /> : null}</p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {v.lastActive ? <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Última actividad")}:</dt><dd>{formatDate(user.lastActive, lang, true, timeZone)}</dd></div> : null}
            {v.joined ? <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Se unió el")}</dt><dd>{formatDate(user.joined, lang, false, timeZone)}</dd></div> : null}
            {v.followers ? <div className="flex gap-1.5"><dd className="font-semibold">{user.followers}</dd><dt className="text-muted-foreground">{t("seguidores")}</dt></div> : null}
          </dl>
        </div>
      </div>
    </>
  );
}

function ListSkeleton() {
  return <div role="status" aria-label="Cargando" className="divide-y rounded-md border">{[0, 1, 2, 3].map((i) => <div key={i} className="flex items-center gap-3 p-3.5"><div className="tx-skel size-10 shrink-0 rounded-full!" /><div className="flex-1 space-y-2"><div className="tx-skel h-3.5 w-1/3" /><div className="tx-skel h-3 w-1/2" /></div></div>)}</div>;
}
function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const t = useT();
  if (pages <= 1) return null;
  return (
    <nav aria-label={t("Paginación")} className="mt-4 flex items-center justify-between gap-3 text-sm">
      <Button type="button" size="sm" variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}><ChevronLeft aria-hidden />{t("Anterior")}</Button>
      <span className="font-mono text-xs text-muted-foreground" aria-current="page">{t("Página {a} de {b}", { a: page + 1, b: pages })}</span>
      <Button type="button" size="sm" variant="outline" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>{t("Siguiente")}<ChevronRight aria-hidden /></Button>
    </nav>
  );
}
function useProfileList<T>(id: string, section: string, enabled = true) {
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ["public-profile", id, section, page], enabled,
    queryFn: () => readProfilePage<T & { total: number }>(id, section, page),
    retry: false,
  });
  return { ...query, page, setPage, pages: Math.ceil((query.data?.total || 0) / 10) };
}

/* ---------- Perfil ---------- */
export function ProfileAbout({ user, own }: { user: User; own: boolean }) {
  const { t, lang, timeZone } = usePrefs();
  const v = user.visibility;
  const rows: [string, ReactNode][] = [];
  if (v.name) rows.push([t("Nombre"), user.name]);
  rows.push([t("Usuario"), `@${user.username}`]);
  if (v.email) rows.push([t("Correo electrónico"), user.email]);
  if (v.role) rows.push([t("Rol"), t(user.role)]);
  if (v.joined) rows.push([t("Fecha de registro"), formatDate(user.joined, lang, false, timeZone)]);
  if (v.lastActive) rows.push([t("Última actividad"), formatDate(user.lastActive, lang, true, timeZone)]);
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-label={t("Biografía")}>
          <h2 className="tx-label mb-2">{t("Biografía")}</h2>
          {user.bio ? <div className="tx-prose text-[0.96rem]"><PublishedHtml html={user.bio} /></div> : <EmptyState title={t("Sin biografía")} text={own ? t("Añade una biografía desde los ajustes de tu perfil público.") : t("Esta persona aún no ha escrito su biografía.")} />}
        </section>
        <section aria-label={t("Detalles")}>
          <h2 className="tx-label mb-2">{t("Detalles")}</h2>
          <dl className="divide-y rounded-md border bg-card text-sm">
            {rows.map(([k, val]) => <div key={k} className="px-3.5 py-2.5"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium break-words">{val}</dd></div>)}
          </dl>
        </section>
      </div>
    </>
  );
}

/* ---------- Publicaciones ---------- */
type FeedPost = { id: string; author_id: number; username: string; created_at: string; body: string; replies?: FeedPost[] };
function toPost(item: FeedPost): Post {
  return { id: String(item.id), author: toUser({ id: item.author_id, username: item.username }), date: item.created_at, text: item.body, replies: (item.replies || []).map(toPost) };
}

export function ProfilePosts({ user, own }: { user: User; own: boolean }) {
  const { t, lang, me, timeZone } = usePrefs();
  const query = useProfileList<{ posts: FeedPost[] }>(user.id, "feed");
  const client = useQueryClient();
  const posts = (query.data?.posts || []).map(toPost);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<string | null>(null);
  const canPost = Boolean(me && user.canPost);
  async function publish(body: string, parentId?: string) {
    if (busy || !body.trim()) return;
    setBusy(true);
    try {
      await publishFeedMessage(user.id, { body: { body: body.trim(), ...(parentId ? { parentId } : {}) } });
      if (parentId) setReply(null); else { setText(""); query.setPage(0); }
      await client.invalidateQueries({ queryKey: ["public-profile", user.id, "feed"] });
      toast.success(t("Publicación enviada."));
    } catch { toast.error(t("No se pudo completar la solicitud.")); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!del) return;
    try {
      await deleteFeedMessage(user.id, del);
      await client.invalidateQueries({ queryKey: ["public-profile", user.id, "feed"] });
      toast.success(t("Publicación eliminada."));
    } catch { toast.error(t("No se pudo completar la solicitud.")); }
    finally { setDel(null); }
  }
  return (
    <>
      {canPost && me ? (
        <form className="mb-5 grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-md border bg-card p-3.5" onSubmit={(e) => {
          e.preventDefault();
          void publish(text);
        }}>
          <UserAvatar user={me} size={40} />
          <div className="min-w-0 space-y-2">
            <label htmlFor="tx-compose" className="sr-only">{t("Escribe una publicación")}</label>
            <textarea id="tx-compose" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} placeholder={own ? t("Comparte una novedad…") : t("Escribe algo a {n}…", { n: user.name.split(" ")[0] ?? "" })} className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm" />
            <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs text-muted-foreground">{text.length}/500</span><Button type="submit" size="sm" disabled={!text.trim() || busy}>{busy ? <><Spinner />{t("Publicando…")}</> : t("Publicar")}</Button></div>
          </div>
        </form>
      ) : (
        <p role="note" className="mb-5 rounded-md border bg-muted/50 px-3.5 py-2.5 text-sm text-muted-foreground">
          {!me ? <><Link to="/login" className="font-medium text-link underline underline-offset-4">{t("Inicia sesión")}</Link> {t("para publicar en este perfil.")}</> : user.feed === "followers" ? t("Solo los seguidores de este perfil pueden publicar aquí.") : t("Este perfil no admite publicaciones de otras personas.")}
        </p>
      )}
      {query.isPending ? <ListSkeleton /> : query.error ? <ErrorState /> : posts.length === 0 ? <EmptyState title={t("Aún no hay publicaciones")} text={t("Las publicaciones de este perfil aparecerán aquí.")} /> : (
        <ul className="space-y-3">
          {posts.map((p) => {
            const a = p.author;
            const mine = !!me && (own || a.id === me.id);
            return (
              <li key={p.id} className="rounded-md border bg-card p-3.5">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3">
                  <UserAvatar user={a} size={40} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><Link to="/profile/$id" params={{ id: profileName(a.username, a.id) }} className="font-semibold hover:underline">{a.name}</Link><time dateTime={p.date} className="text-xs text-muted-foreground">{formatDate(p.date, lang, true, timeZone)}</time></p>
                    <p className="mt-1 text-[0.94rem] break-words">{p.text}</p>
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><MessageSquare className="size-3.5" aria-hidden />{p.replies.length} {t("respuestas")}</p>
                    {canPost ? <Button type="button" variant="ghost" size="sm" onClick={() => setReply({ id: p.id, text: "" })}>{t("Responder")}</Button> : null}
                  </div>
                  {mine ? <Button type="button" size="icon" variant="ghost" className="size-8 text-danger hover:text-danger" aria-label={t("Eliminar publicación")} onClick={() => setDel(p.id)}><Trash2 aria-hidden /></Button> : <span />}
                </div>
                {p.replies.length ? (
                  <ul className="mt-3 ml-5 space-y-3 border-l pl-4 sm:ml-[3.25rem]">
                    {p.replies.map(r => { const ra = r.author; return (
                      <li key={r.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2.5">
                        <UserAvatar user={ra} size={28} />
                        <div className="min-w-0"><p className="flex flex-wrap items-baseline gap-x-2 text-sm"><Reply className="size-3 text-muted-foreground" aria-hidden /><Link to="/profile/$id" params={{ id: profileName(ra.username, ra.id) }} className="font-semibold hover:underline">{ra.name}</Link><time dateTime={r.date} className="text-xs text-muted-foreground">{formatDate(r.date, lang, true, timeZone)}</time></p><p className="text-sm break-words">{r.text}</p></div>{me && (own || ra.id === me.id) ? <Button type="button" size="icon" variant="ghost" aria-label={t("Eliminar")} onClick={() => setDel(r.id)}><Trash2 aria-hidden /></Button> : null}
                      </li>
                    ); })}
                  </ul>
                ) : null}
                {reply?.id === p.id ? <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); void publish(reply.text, p.id); }}>
                  <textarea value={reply.text} aria-label={t("Responder")} maxLength={500} onChange={e => setReply({ id: p.id, text: e.target.value })} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
                  <Button type="button" size="sm" variant="ghost" onClick={() => setReply(null)}>{t("Cancelar")}</Button>
                  <Button type="submit" size="sm" disabled={!reply.text.trim() || busy}>{t("Publicar")}</Button>
                </form> : null}
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={query.page} pages={query.pages} onPage={query.setPage} />
      <AlertDialog open={del !== null} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t("¿Eliminar esta publicación?")}</AlertDialogTitle><AlertDialogDescription>{t("Se eliminará junto con sus respuestas. Esta acción no se puede deshacer.")}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void remove()}>{t("Eliminar")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/* ---------- Actividad ---------- */
const activityLabels: Record<string, string> = {
  reading_documentation: "Leyó documentación",
  updating_profile: "Actualizó su perfil",
  managing_site: "Administró el sitio",
};
export function ProfileActivity({ user }: { user: User; own: boolean }) {
  const { t, lang, timeZone } = usePrefs();
  const visible = user.visibility.activity;
  const pg = useProfileList<{ activity: { id: number; action: string; created_at: string }[] }>(user.id, "activity", visible);
  if (!visible) return <EmptyState title={t("Actividad no visible")} text={t("Esta persona ha decidido no mostrar su actividad.")} />;
  if (pg.isPending) return <ListSkeleton />;
  if (pg.error) return <ErrorState />;
  if (!pg.data?.activity.length) return <EmptyState title={t("Sin actividad reciente")} />;
  return <>
    <ol className="divide-y rounded-md border bg-card">
      {pg.data.activity.map(item => <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-3.5 py-3">
        <span className="mt-0.5 flex size-7 items-center justify-center rounded-full border bg-background text-muted-foreground"><FilePen className="size-3.5" aria-hidden /></span>
        <div className="min-w-0"><p className="text-sm break-words">{t(activityLabels[item.action] || "Actividad")}</p><time className="text-xs text-muted-foreground" dateTime={item.created_at}>{formatDate(item.created_at, lang, true, timeZone)}</time></div>
      </li>)}
    </ol>
    <Pager page={pg.page} pages={pg.pages} onPage={pg.setPage} />
  </>;
}

export function ProfilePeople({ user, own, kind }: { user: User; own: boolean; kind: "followers" | "following" }) {
  const t = useT();
  const visible = own || user.visibility.followers;
  const pg = useProfileList<{ users: Record<string, unknown>[] }>(user.id, kind, visible);
  if (!visible) return <EmptyState title={t("Lista no visible")} text={t("Esta persona ha decidido no mostrar esta lista.")} />;
  if (pg.isPending) return <ListSkeleton />;
  if (pg.error) return <ErrorState />;
  if (!pg.data?.users.length) return <EmptyState title={kind === "followers" ? t("Aún no tiene seguidores") : t("Aún no sigue a nadie")} />;
  return <>
    <ul className="divide-y rounded-md border bg-card">
      {pg.data.users.map((row, index) => {
        if (row["private"]) return <li key={index} className="px-3.5 py-3 text-sm text-muted-foreground">{t("Perfil no disponible")}</li>;
        const u = toUser(row);
        return <li key={u.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-3.5 py-3">
          <UserAvatar user={u} size={40} />
          <div className="min-w-0"><Link to="/profile/$id" params={{ id: profileName(u.username, u.id) }} className="block truncate text-sm font-semibold hover:underline">{u.name}</Link><p className="truncate text-xs text-muted-foreground">@{u.username}</p></div>
        </li>;
      })}
    </ul>
    <Pager page={pg.page} pages={pg.pages} onPage={pg.setPage} />
  </>;
}
