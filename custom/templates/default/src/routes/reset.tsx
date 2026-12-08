import { createFileRoute } from "@tanstack/react-router";
import { ResetScreen } from "@/components/auth/screens";

export const Route = createFileRoute("/reset")({
  head: () => ({
    meta: [
      { title: "Recuperar contraseña — TxWiki" },
      { name: "description", content: "Recuperar contraseña en TxWiki." },
      { property: "og:title", content: "Recuperar contraseña — TxWiki" },
      { property: "og:description", content: "Recuperar contraseña en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetScreen,
});
