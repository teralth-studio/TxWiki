import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useT, useViewState } from "@/lib/prefs";
import { ErrorState } from "@/components/common/ui";
import { AppFrame, PlainMain } from "@/components/wiki/shell";
import { ProfileHeader, ProfileSkeleton, ProfileUnavailable, TABS, useProfile } from "@/components/profile/views";

export const Route = createFileRoute("/profile/$id")({
  head: () => ({
    meta: [
      { title: "Perfil — TxWiki" },
      { name: "description", content: "Perfil público de una persona de la comunidad de TxWiki." },
      { property: "og:title", content: "Perfil — TxWiki" },
      { property: "og:description", content: "Perfil público de una persona de la comunidad de TxWiki." },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProfileLayout,
});

function ProfileLayout() {
  const { id } = Route.useParams();
  const t = useT();
  const state = useViewState();
  const { user, own, available, ownerPreview, loading, failed } = useProfile(id);
  return (
    <AppFrame>
      <PlainMain width="max-w-4xl">
        {(loading || state === "loading") ? <ProfileSkeleton /> : (failed || state === "load-error") ? <ErrorState /> : !user || !available ? <ProfileUnavailable /> : (
          <>
            <ProfileHeader user={user} own={own} ownerPreview={ownerPreview} />
            <nav aria-label={t("Secciones del perfil")} className="tx-scroll-x mt-4 flex gap-1 border-b">
              {TABS.map((tb) => {
                const cls = "-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground";
                const active = { className: "border-primary! font-semibold text-foreground!", "aria-current": "page" as const };
                return tb.tab === "" ? (
                  <Link key="perfil" to="/profile/$id" params={{ id }} className={cls} activeOptions={{ exact: true }} activeProps={active}>{t(tb.label)}</Link>
                ) : (
                  <Link key={tb.tab} to="/profile/$id/$tab" params={{ id, tab: tb.tab }} className={cls} activeProps={active}>{t(tb.label)}</Link>
                );
              })}
            </nav>
            <div className="mt-5"><Outlet /></div>
          </>
        )}
      </PlainMain>
    </AppFrame>
  );
}
