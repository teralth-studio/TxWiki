import { createFileRoute } from "@tanstack/react-router";
import { VerifyScreen } from "@/components/auth/screens";

export const Route = createFileRoute("/verify")({
  head: () => ({
    meta: [
      { title: "Verifica tu correo — TxWiki" },
      { name: "description", content: "Verifica tu correo en TxWiki." },
      { property: "og:title", content: "Verifica tu correo — TxWiki" },
      { property: "og:description", content: "Verifica tu correo en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: VerifyScreen,
});
