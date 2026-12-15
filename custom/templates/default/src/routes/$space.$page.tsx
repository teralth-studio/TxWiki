import { createFileRoute } from "@tanstack/react-router";
import { LivePage } from "@/components/wiki/live-page";
export const Route = createFileRoute("/$space/$page")({ component: ArticleRoute });
function ArticleRoute() {
  const { space, page } = Route.useParams();
  return <LivePage first={space} slug={page} />;
}
