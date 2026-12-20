// The PDF check page: draws sample reports of every type through the app's
// own printable layout and PDF engine, and shows each page as it will be
// sent. Local only; nothing here is part of the app. See the skill
// .claude/skills/report-pdf-qa.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

const ROOT = path.resolve(__dirname, "../..");
process.chdir(ROOT);

export default defineConfig({
  root: path.resolve(__dirname),
  envDir: ROOT,
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(ROOT, "src") } },
  css: { postcss: ROOT },
  server: { host: "127.0.0.1", port: 8094, strictPort: true, fs: { allow: [ROOT] } },
});
