import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { usePrefs, useViewState } from "@/lib/prefs";
import { useSpaces } from "@/data/wiki";
import { EmptyState, ErrorState, PageLink } from "@/components/common/ui";
import { SpaceMark } from "@/components/wiki/shell";
import { useSite } from "@/data/site";
import { WikiShell } from "@/components/wiki/page";

export const Route = createFileRoute("/spaces")({
  head: () => ({
    meta: [
      { title: "Explorar espacios — TxWiki" },
      { name: "description", content: "Todos los espacios de documentación disponibles en TxWiki." },
      { property: "og:title", content: "Explorar espacios — TxWiki" },
      { property: "og:description", content: "Todos los espacios de documentación disponibles en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Spaces,
});

function Spaces() {
  const { t, lang } = usePrefs();
  const state = useViewState();
  const list = useSpaces(lang);
  const site = useSite(lang);
  return (
    <WikiShell spaceSlug="" bare>
      <p className="tx-label">{t("Espacios")}</p>
      <h1 className="mt-2 text-[2rem] leading-tight font-semibold tracking-tight">{t("Explorar espacios")}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{t("Cada espacio reúne la documentación de un proyecto, con su propio árbol de páginas.")}</p>
      <div className="mt-8">
        {state === "loading" || site.loading ? (
          <div role="status" aria-label="Cargando" className="grid gap-3 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="tx-skel h-[7.5rem]" />)}</div>
        ) : state === "error" || site.failed ? (
          <ErrorState />
        ) : list.length === 0 ? (
          <EmptyState title={t("No hay espacios disponibles")} text={t("Cuando se publique un espacio aparecerá aquí.")} />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.map((s) => {
              return (
                <li key={s.slug}>
                  <PageLink path={s.home} className="group flex h-full min-h-[7.5rem] flex-col gap-2 rounded-md border bg-card p-4 hover:border-primary">
                    <span className="flex items-center gap-2.5"><SpaceMark space={s} /><span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span><ArrowRight className="size-4 shrink-0 text-muted-foreground group-hover:text-link" aria-hidden /></span>
                    <span className="text-sm text-muted-foreground">{t(s.description)}</span>
                  </PageLink>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </WikiShell>
  );
}
