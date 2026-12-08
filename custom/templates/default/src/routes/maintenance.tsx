import { createFileRoute } from "@tanstack/react-router";
import { ErrorScreen } from "@/components/common/error-page";

export const Route = createFileRoute("/maintenance")({
  head: () => ({
    meta: [
      { title: "Sitio en mantenimiento — TxWiki" },
      { name: "description", content: "TxWiki está temporalmente indisponible por mantenimiento." },
      { property: "og:title", content: "Sitio en mantenimiento — TxWiki" },
      { property: "og:description", content: "TxWiki está temporalmente indisponible por mantenimiento." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <ErrorScreen code="maintenance" />,
});
