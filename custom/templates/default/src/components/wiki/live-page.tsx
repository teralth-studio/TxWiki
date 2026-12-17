import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useT,usePrefs } from "@/lib/prefs";
import { ApiError } from "@wiki-client/api";
import { toPage, useLivePage, useLiveSpaces, wikiConfigQuery, wikiTree } from "@/data/live-wiki";
import { ArticleSkeleton, WikiPage, WikiShell } from "./page";
import { ErrorScreen } from "@/components/common/error-page";

export function LivePage({ first, slug, navigation }: { first?: string; slug?: string; navigation?: string }) {
  const { lang } = usePrefs();
  const spaces = useLiveSpaces();
  const config=useQuery(wikiConfigQuery);
  const space = first && (slug || spaces.some(row => row.slug === first)) ? first : "main";
  const pageSlug = navigation || slug || (space === "main" ? first : undefined);
  const query = useLivePage(space,pageSlug,Boolean(navigation),!first||Boolean(slug)||!config.isPending);
  const name=config.data?.site?.name||"TxWiki";
  const localized=query.data?.page?.titles;
  const title=localized?.[lang]||localized?.["en"]||Object.values(localized||{})[0];
  useEffect(()=>{document.title=title?`${title} | ${name}`:name;},[title,name]);
  if (config.isError) return <ErrorScreen code="500" />;
  if (query.isPending) return <WikiShell spaceSlug={space}><ArticleSkeleton /></WikiShell>;
  if (query.error) {
    const status = query.error instanceof ApiError ? query.error.status : 500;
    return <ErrorScreen code={status === 401 ? "401" : status === 403 ? "403" : status === 404 ? "404" : "500"} />;
  }
  const tree = wikiTree(space, query.data, lang);
  const page = toPage(space, query.data, lang, tree, navigation);
  if (!page) {
    if (!pageSlug && spaces.some(row => row.slug === space) && !query.data.pages?.length) {
      return <EmptySpace space={space} />;
    }
    return <ErrorScreen code="404" />;
  }
  if (page.redirect) return <RedirectPage space={space} target={page.redirect} title={page.title}/>;
  return <WikiPage page={page} tree={tree} />;
}

function EmptySpace({ space }: { space: string }) {
  const t = useT();
  return <WikiShell spaceSlug={space}><p>{t("Este espacio aún no tiene páginas.")}</p></WikiShell>;
}

function RedirectPage({space,target,title}:{space:string;target:string;title:string}) {
  const t=useT();
  const url=new URL(target,window.location.origin);
  const local=url.origin===window.location.origin&&url.pathname+url.search!==window.location.pathname+window.location.search;
  useEffect(()=>{if(local)window.location.replace(url.href);},[local,url.href]);
  return <WikiShell spaceSlug={space} bare><h1>{title}</h1><a href={url.href} rel="noreferrer">{t("Continuar")}</a></WikiShell>;
}
