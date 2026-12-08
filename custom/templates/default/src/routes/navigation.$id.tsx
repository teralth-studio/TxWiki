import { createFileRoute } from "@tanstack/react-router";
import { LiveArticle } from "@/components/wiki/page";
export const Route = createFileRoute("/navigation/$id")({ component: () => <LiveArticle navigation slug={Route.useParams().id} /> });
