import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Connection settings for unit tests come from .env.test: a dummy project,
    // never the address or key of a real database.
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // The report-pdf edge function imports pdf-lib the Deno way; the tests
      // of its marking code run it from node_modules.
      "npm:pdf-lib@1.17.1": "pdf-lib",
    },
  },
});
