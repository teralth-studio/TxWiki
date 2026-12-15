import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: { "@/components/admin": path.resolve(__dirname, "../../panel_templates/default/components"), "@": path.resolve(__dirname, "./src"), "@wiki-client": path.resolve(__dirname, "../../../scripts/wiki-client") },
  },
});
