import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@wiki-client/api";
import { readPublicProfile, setFollowing, readProfilePage, publishFeedMessage, deleteFeedMessage } from "@wiki-client/endpoints";
import { serverUser, postAuthor, type ServerPost } from "@/data/live-users";
import DOMPurify from "dompurify";
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, EyeOff, FilePen, FilePlus, MessageSquare, PenLine, Reply, Trash2, UserPlus, UserX } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatDate, usePrefs, useT, useViewState } from "@/lib/prefs";
import { type User } from "@/data/users";
import { EmptyState, ErrorState, PageLink, RoleBadge, Spinner, UserAvatar } from "@/components/common/ui";
import { ProfileCover } from "./cover";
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
  const query = useQuery({
    queryKey: ["public-profile", id, me?.id],
    queryFn: ({ signal }) => readPublicProfile<{ profile: Record<string, unknown> }>(id, { signal }),
    enabled: ready, retry: false,
  });
  const user = query.data?.profile ? serverUser(query.data.profile) : undefined;
  const own = user?.isOwner === true;
  const available = Boolean(user && (user.publicProfile || own));
  const failed = query.isError && !(query.error instanceof ApiError && [403, 404].includes(query.error.status));
  return { user, own, available, ownerPreview: own && !user?.publicProfile, me, loading: query.isPending, failed };
}

function FollowButton({ user, small }: { user: User; small?: boolean }) {
  const { t, me } = usePrefs();
  const cache = useQueryClient();
  const [override, setOverride] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const on = override ?? user.isFollowing ?? false;
  if (!me) return <Button asChild size="sm" variant="outline"><Link to="/login"><UserPlus aria-hidden />{t("Inicia sesión para seguir")}</Link></Button>;
  if (me.id === user.id) return null;
  return <Button type="button" size="sm" variant={on ? "outline" : "default"} aria-pressed={on}
    className={cn(small && "h-7 px-2.5 text-xs")} disabled={busy} onClick={() => {
      setBusy(true);
      void setFollowing(user.id, { method: on ? "DELETE" : "POST" }).then(async () => {
        setOverride(!on);
        await cache.invalidateQueries({ queryKey: ["public-profile", user.id] });
      }).catch(error => toast.error(error.message)).finally(() => setBusy(false));
    }}>{on ? t("Dejar de seguir") : <><UserPlus aria-hidden />{t("Seguir")}</>}</Button>;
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
  const { t, lang,timeZone } = usePrefs();
  const v = own ? { ...user.visibility, name: true, avatar: true } : user.visibility;
  return (
    <>
      {ownerPreview ? (
        <p role="status" className="mb-3 flex items-start gap-2 rounded-md border border-warning/35 bg-warning-soft px-3 py-2 text-sm text-warning"><EyeOff className="mt-0.5 size-4 shrink-0" aria-hidden /><span><strong>{t("Vista previa privada.")}</strong> {t("Tu perfil está oculto: solo tú puedes ver esta página.")}</span></p>
      ) : null}
      <div className="overflow-hidden rounded-lg border bg-card">
        {user.banner ? <img src={user.banner} alt="" className="h-28 w-full object-cover sm:h-40" /> : user.cover ? <ProfileCover kind={user.cover} className="h-28 sm:h-40" /> : <div className="h-14 border-b bg-muted/50 sm:h-16" aria-hidden />}
        <div className="px-4 pb-4 sm:px-6">
          <div className="flex items-end justify-between gap-3">
            <UserAvatar user={user} size={88} hidePhoto={!v.avatar} className="-mt-10 ring-4 ring-card" />
            <div className="pb-1">{own ? <Button asChild size="sm" variant="outline"><Link to="/settings/$section" params={{ section: "public" }}><PenLine aria-hidden />{t("Editar perfil")}</Link></Button> : <FollowButton user={user} />}</div>
          </div>
          <h1 className="mt-3 text-xl font-semibold tracking-tight break-words">{v.name ? user.name : `@${user.username}`}</h1>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground"><span className="break-all">@{user.username}</span>{v.role ? <RoleBadge role={user.role} /> : null}</p>
          <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {v.lastActive ? <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Última actividad")}:</dt><dd>{formatDate(user.lastActive,lang,true,timeZone)}</dd></div> : null}
            {v.joined ? <div className="flex gap-1.5"><dt className="text-muted-foreground">{t("Se unió el")}</dt><dd>{formatDate(user.joined,lang,false,timeZone)}</dd></div> : null}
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
function usePaged<T>(list: T[], size: number) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(list.length / size);
  return { page, pages, setPage, slice: list.slice(page * size, page * size + size) };
}
function TabState({ children }: { children: ReactNode }) {
  const state = useViewState();
  if (state === "tab-loading") return <ListSkeleton />;
  if (state === "error") return <ErrorState />;
  return <>{children}</>;
}

/* ---------- Perfil ---------- */
export function ProfileAbout({ user, own }: { user: User; own: boolean }) {
  const { t, lang,timeZone } = usePrefs();
  const v = user.visibility;
  const rows: [string, ReactNode][] = [];
  if (v.name) rows.push([t("Nombre"), user.name]);
  rows.push([t("Usuario"), `@${user.username}`]);
  if (v.email) rows.push([t("Correo electrónico"), user.email]);
  if (v.role) rows.push([t("Rol"), t(user.role)]);
  if (v.joined) rows.push([t("Fecha de registro"), formatDate(user.joined,lang,false,timeZone)]);
  if (v.lastActive) rows.push([t("Última actividad"), formatDate(user.lastActive,lang,true,timeZone)]);
  return (
    <TabState>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-label={t("Biografía")}>
          <h2 className="tx-label mb-2">{t("Biografía")}</h2>
          {user.bio ? <div className="tx-prose text-[0.96rem]" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(user.bio) }} /> : <EmptyState title={t("Sin biografía")} text={own ? t("Añade una biografía desde los ajustes de tu perfil público.") : t("Esta persona aún no ha escrito su biografía.")} />}
        </section>
        <section aria-label={t("Detalles")}>
          <h2 className="tx-label mb-2">{t("Detalles")}</h2>
          <dl className="divide-y rounded-md border bg-card text-sm">
            {rows.map(([k, val]) => <div key={k} className="px-3.5 py-2.5"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium break-words">{val}</dd></div>)}
          </dl>
        </section>
      </div>
    </TabState>
  );
}

/* ---------- Publicaciones ---------- */
export function ProfilePosts({ user, own }: { user: User; own: boolean }) {
  const { t, lang,me,timeZone } = usePrefs();
  const state = useViewState();
  const [page, setPage] = useState(0);
  const cache = useQueryClient();
  const feed = useQuery({ queryKey: ["profile-feed", user.id, page, me?.id],
    queryFn: ({ signal }) => readProfilePage<{ posts: ServerPost[]; total: number }>(user.id, "feed", page, { signal }), retry: false });
  const posts = state === "empty" ? [] : feed.data?.posts || [];
  const [reply, setReply] = useState<string>();
  const [replyText, setReplyText] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<string | null>(null);
  const canPost = Boolean(me && user.canPost);
  async function submit(body: string, parentId?: string) {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      await publishFeedMessage(user.id, { body: { body, ...(parentId ? { parentId } : {}) } });
      await cache.invalidateQueries({ queryKey: ["profile-feed", user.id] });
      setText(""); setReply(undefined); setReplyText("");
      toast.success(t("Publicación enviada."));
    } catch (error) { toast.error(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  return (
    <TabState>
      {canPost && me ? (
        <form className="mb-5 grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-md border bg-card p-3.5" onSubmit={(e) => {
          e.preventDefault();
          void submit(text);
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
      {feed.isPending ? <ListSkeleton /> : feed.isError ? <ErrorState /> : posts.length === 0 ? <EmptyState title={t("Aún no hay publicaciones")} text={t("Las publicaciones de este perfil aparecerán aquí.")} /> : (
        <ul className="space-y-3">
          {posts.map((p) => {
            const a = postAuthor(p);
            if (!a) return null;
            const mine = !!me && (own || String(p.author_id) === me.id);
            return (
              <li key={p.id} className="rounded-md border bg-card p-3.5">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3">
                  <UserAvatar user={a} size={40} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm"><Link to="/profile/$id" params={{ id: a.id }} className="font-semibold hover:underline">{a.name}</Link><time dateTime={p.created_at} className="text-xs text-muted-foreground">{formatDate(p.created_at, lang, true, timeZone)}</time></p>
                    <p className="mt-1 text-[0.94rem] break-words">{p.body}</p>
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><MessageSquare className="size-3.5" aria-hidden />{(p.replies?.length || 0)} {t("respuestas")}</p>
                  </div>
                  {mine ? <Button type="button" size="icon" variant="ghost" className="size-8 text-danger hover:text-danger" aria-label={t("Eliminar publicación")} onClick={() => setDel(p.id)}><Trash2 aria-hidden /></Button> : <span />}
                </div>
                {canPost && <Button variant="ghost" size="sm" onClick={() => setReply(p.id)}><Reply />{t("Responder")}</Button>}
                {reply === p.id && <form className="admin-actions" onSubmit={event => { event.preventDefault(); void submit(replyText, p.id); }}>
                  <textarea className="rounded-md border bg-background p-2 text-sm" aria-label={t("Responder")} maxLength={500} value={replyText} onChange={event => setReplyText(event.target.value)} />
                  <Button type="submit" disabled={busy || !replyText.trim()}>{t("Publicar")}</Button>
                  <Button variant="ghost" onClick={() => { setReply(undefined); setReplyText(""); }}>{t("Cancelar")}</Button>
                </form>}
                {(p.replies?.length || 0) ? (
                  <ul className="mt-3 ml-5 space-y-3 border-l pl-4 sm:ml-[3.25rem]">
                    {p.replies?.map((r, i) => { const ra = postAuthor(r); return ra ? (
                      <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
                        <UserAvatar user={ra} size={28} />
                        <div className="min-w-0"><p className="flex flex-wrap items-baseline gap-x-2 text-sm"><Reply className="size-3 text-muted-foreground" aria-hidden /><Link to="/profile/$id" params={{ id: ra.id }} className="font-semibold hover:underline">{ra.name}</Link><time dateTime={r.created_at} className="text-xs text-muted-foreground">{formatDate(r.created_at, lang, true, timeZone)}</time></p><p className="text-sm break-words">{r.body}</p></div>
                      </li>
                    ) : null; })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} pages={Math.ceil((feed.data?.total || 0) / 10)} onPage={setPage} />
      <AlertDialog open={del !== null} onOpenChange={(o) => !o && setDel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{t("¿Eliminar esta publicación?")}</AlertDialogTitle><AlertDialogDescription>{t("Se eliminará junto con sus respuestas. Esta acción no se puede deshacer.")}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>{t("Cancelar")}</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (del) void deleteFeedMessage(user.id, del).then(() => cache.invalidateQueries({ queryKey: ["profile-feed", user.id] })).catch(error => toast.error(error.message)); }}>{t("Eliminar")}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TabState>
  );
}

/* ---------- Actividad ---------- */
const VERB = { edited: ["editó", FilePen], created: ["creó", FilePlus], commented: ["comentó en", MessageSquare], followed: ["empezó a seguir a", UserPlus] } as const;
export function ProfileActivity({ user, own }: { user: User; own: boolean }) {
  const { t, lang,timeZone } = usePrefs();
  const state = useViewState();
  const visible = own || user.visibility.activity;
  const [page, setPage] = useState(0);
  const activity = useQuery({ queryKey: ["profile-activity", user.id, page],
    queryFn: ({ signal }) => readProfilePage<{ activity: { id: number; action: string; created_at: string }[]; total: number }>(user.id, "activity", page, { signal }),
    enabled: visible, retry: false });
  const list = state === "empty" ? [] : activity.data?.activity || [];
  const pg = { slice: list.map(row => ({ id: row.id, verb: "edited" as const, target: row.action, date: row.created_at, to: undefined as string | undefined })),
    page, pages: Math.ceil((activity.data?.total || 0) / 10), setPage };
  return (
    <TabState>
      {!visible ? <EmptyState title={t("Actividad no visible")} text={t("Esta persona ha decidido no mostrar su actividad.")} /> : list.length === 0 ? <EmptyState title={t("Sin actividad reciente")} /> : (
        <>
          <ol className="divide-y rounded-md border bg-card">
            {pg.slice.map((a) => { const [verb, Icon] = VERB[a.verb]; return (
              <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-3.5 py-3">
                <span className="mt-0.5 flex size-7 items-center justify-center rounded-full border bg-background text-muted-foreground"><Icon className="size-3.5" aria-hidden /></span>
                <div className="min-w-0"><p className="text-sm break-words">{t(verb)} {a.to !== undefined ? <PageLink path={a.to} className="font-medium text-link underline underline-offset-4">{a.target}</PageLink> : <strong>{a.target}</strong>}</p><time dateTime={a.date} className="text-xs text-muted-foreground">{formatDate(a.date, lang, true, timeZone)}</time></div>
              </li>
            ); })}
          </ol>
          <Pager page={pg.page} pages={pg.pages} onPage={pg.setPage} />
        </>
      )}
    </TabState>
  );
}

/* ---------- Seguidores / Seguidos ---------- */
export function ProfilePeople({ user, own, kind }: { user: User; own: boolean; kind: "followers" | "following" }) {
  const t = useT();
  const state = useViewState();
  const visible = own || user.visibility.followers;
  const [page, setPage] = useState(0);
  const people = useQuery({ queryKey: ["profile-people", user.id, kind, page],
    queryFn: ({ signal }) => readProfilePage<{ users: Record<string, unknown>[]; total: number }>(user.id, kind, page, { signal }),
    enabled: visible, retry: false });
  const list = state === "empty" ? [] : (people.data?.users || []).filter(row => !row["private"]).map(serverUser);
  const pg = { slice: list, page, pages: Math.ceil((people.data?.total || 0) / 10), setPage };
  return (
    <TabState>
      {!visible ? <EmptyState title={t("Lista no visible")} text={t("Esta persona ha decidido no mostrar esta lista.")} /> : list.length === 0 ? (
        <EmptyState title={kind === "followers" ? t("Aún no tiene seguidores") : t("Aún no sigue a nadie")} />
      ) : (
        <>
          <ul className="divide-y rounded-md border bg-card">
            {pg.slice.map((u) => (
              <li key={u.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-3">
                <UserAvatar user={u} size={40} />
                <div className="min-w-0"><Link to="/profile/$id" params={{ id: u.id }} className="block truncate text-sm font-semibold hover:underline">{u.name}</Link><p className="truncate text-xs text-muted-foreground">@{u.username}</p></div>
                <FollowButton user={u} small />
              </li>
            ))}
          </ul>
          <Pager page={pg.page} pages={pg.pages} onPage={pg.setPage} />
        </>
      )}
    </TabState>
  );
}
