import { createFileRoute } from "@tanstack/react-router";
import { LoginScreen } from "@/components/auth/screens";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Iniciar sesión — TxWiki" },
      { name: "description", content: "Iniciar sesión en TxWiki." },
      { property: "og:title", content: "Iniciar sesión — TxWiki" },
      { property: "og:description", content: "Iniciar sesión en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LoginScreen,
});
