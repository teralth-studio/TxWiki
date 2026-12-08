import { createFileRoute } from "@tanstack/react-router";
import { TwoFactorScreen } from "@/components/auth/screens";

export const Route = createFileRoute("/two-factor")({
  head: () => ({
    meta: [
      { title: "Verificación en dos pasos — TxWiki" },
      { name: "description", content: "Verificación en dos pasos en TxWiki." },
      { property: "og:title", content: "Verificación en dos pasos — TxWiki" },
      { property: "og:description", content: "Verificación en dos pasos en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TwoFactorScreen,
});
