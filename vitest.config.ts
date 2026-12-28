import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // As Next.js does it: no file has to import React only for its JSX.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["tests/setup.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
});
