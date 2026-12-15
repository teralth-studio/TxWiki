import { createFileRoute } from "@tanstack/react-router";
import { LivePage } from "@/components/wiki/live-page";
export const Route = createFileRoute("/$space/")({ component: SpaceRoute });
function SpaceRoute() {
  const { space } = Route.useParams();
  return <LivePage first={space} />;
}
