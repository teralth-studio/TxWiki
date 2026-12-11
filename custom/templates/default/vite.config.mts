import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

const root = fileURLToPath(new URL(".", import.meta.url));
export default defineConfig({
  root,
  base: "/",
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)), "@wiki-client": fileURLToPath(new URL("../../../scripts/wiki-client", import.meta.url)) } },
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  build: { outDir: "build", assetsDir: "wiki-assets", sourcemap: false },
  server: { port: 8080, proxy: { "/api": "http://127.0.0.1:3000", "/media": "http://127.0.0.1:3000", "/uploads": "http://127.0.0.1:3000", "/auth": "http://127.0.0.1:3000" } },
});
