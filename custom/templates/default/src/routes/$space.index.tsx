import { createFileRoute } from "@tanstack/react-router";
import { LiveArticle } from "@/components/wiki/page";

export const Route = createFileRoute("/$space/")({ component: () => <LiveArticle segment={Route.useParams().space} /> });
