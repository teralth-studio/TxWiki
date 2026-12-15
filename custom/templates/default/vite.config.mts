import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const clientRoot = process.env["TXWIKI_REPOSITORY"] || resolve(root, "../../..");
const backend = process.env["TXWIKI_DEV_ORIGIN"] || "http://127.0.0.1:3000";

export default defineConfig({
  root,
  resolve: { alias: { "@/components/admin": resolve(root, "../../panel_templates/default/components"), "@": resolve(root, "src"), "@wiki-client": resolve(clientRoot, "scripts/wiki-client") } },
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true, routeFileIgnorePattern: "^(demo\\.|admin\\.catalog\\.)" }), react(), tailwindcss()],
  build: { outDir: "build", assetsDir: "wiki-assets" },
  server: { proxy: Object.fromEntries(["/api", "/media", "/uploads", "/languages", "/auth"].map(path => [path, backend])) },
});
