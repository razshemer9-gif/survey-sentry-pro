// The PDF check page: draws sample reports of every type through the app's
// own printable layout and PDF engine, and shows each page as it will be
// sent. Local only; nothing here is part of the app. See the skill
// .claude/skills/report-pdf-qa.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";

const ROOT = path.resolve(__dirname, "../..");
process.chdir(ROOT);

export default defineConfig({
  root: path.resolve(__dirname),
  envDir: ROOT,
  plugins: [react(), {
    // Saves each page the check page draws to qa/pdf/out/<type>/page-NN.jpg,
    // so the pages can be looked at as files. Dev server only; out/ is not
    // committed.
    name: "pdf-qa-save",
    configureServer(server) {
      server.middlewares.use("/__save", (req, res) => {
        let body = "";
        req.on("data", (c) => { body += c; });
        req.on("end", () => {
          try {
            const { type, page, dataUrl } = JSON.parse(body) as { type: string; page: number; dataUrl: string };
            if (!/^[a-z0-9_]+$/.test(type) || !Number.isInteger(page)) throw new Error("bad name");
            const dir = path.resolve(__dirname, "out", type);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, `page-${String(page).padStart(2, "0")}.jpg`), Buffer.from(dataUrl.split(",")[1], "base64"));
            res.statusCode = 204; res.end();
          } catch (e) { res.statusCode = 400; res.end(String(e)); }
        });
      });
    },
  }],  resolve: { alias: { "@": path.resolve(ROOT, "src") } },
  css: { postcss: ROOT },
  server: { host: "127.0.0.1", port: 8094, strictPort: true, fs: { allow: [ROOT] } },
});
