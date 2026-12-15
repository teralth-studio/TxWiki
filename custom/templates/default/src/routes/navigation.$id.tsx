import { createFileRoute } from "@tanstack/react-router";
import { LivePage } from "@/components/wiki/live-page";
export const Route = createFileRoute("/navigation/$id")({ component: NavigationRoute });
function NavigationRoute() {
  return <LivePage navigation={Route.useParams().id} />;
}
