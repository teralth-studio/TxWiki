import { createFileRoute } from "@tanstack/react-router";
import { ErrorScreen } from "@/components/common/error-page";

export const Route = createFileRoute("/error/$code")({
  head: ({ params }) => ({
    meta: [
      { title: `Error ${params.code} — TxWiki` },
      { name: "description", content: "Pantalla pública de error de TxWiki." },
      { property: "og:title", content: `Error ${params.code} — TxWiki` },
      { property: "og:description", content: "Pantalla pública de error de TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ErrorRoute,
});

function ErrorRoute() {
  const { code } = Route.useParams();
  return <ErrorScreen code={code} />;
}
