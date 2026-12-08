import { createFileRoute } from "@tanstack/react-router";
import { LiveArticle } from "@/components/wiki/page";

export const Route = createFileRoute("/$space/$page")({ component: () => <LiveArticle segment={Route.useParams().space} slug={Route.useParams().page} /> });
