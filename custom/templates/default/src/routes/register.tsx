import { createFileRoute } from "@tanstack/react-router";
import { RegisterScreen } from "@/components/auth/screens";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Crear cuenta — TxWiki" },
      { name: "description", content: "Crear cuenta en TxWiki." },
      { property: "og:title", content: "Crear cuenta — TxWiki" },
      { property: "og:description", content: "Crear cuenta en TxWiki." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RegisterScreen,
});
