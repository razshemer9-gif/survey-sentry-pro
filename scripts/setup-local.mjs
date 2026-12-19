#!/usr/bin/env node
/**
 * One-time setup of a local copy: checks Node, installs the packages, and
 * writes .env.development.local with the TEST project's address and key.
 *
 *   node scripts/setup-local.mjs
 *
 * Safe to run again: an existing .env.development.local is kept unless you
 * agree to replace it. The live project is refused here on purpose.
 */
import { existsSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createInterface } from "node:readline";
import { stdin, stdout, exit } from "node:process";

const LIVE_REF = "dkbujtvotivpqyomyhnf";
const TEST_URL = "https://lbyunqijwtwviothfwnh.supabase.co"; // shemer-projects-TEST
const ENV_FILE = ".env.development.local";

if (!existsSync("package.json") || !existsSync("vite.config.ts")) {
  console.error("הרץ את הסקריפט מתוך תיקיית הפרויקט (survey-sentry-pro).");
  exit(1);
}

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`נדרש Node.js 20 ומעלה. מותקן אצלך ${process.versions.node}. התקן LTS מ-nodejs.org.`);
  exit(1);
}
console.log(`✔ Node.js ${process.versions.node}`);

console.log("… מתקין חבילות (npm install), זה לוקח דקה-שתיים");
execSync("npm install", { stdio: "inherit" });
console.log("✔ החבילות הותקנו");

const rl = createInterface({ input: stdin, output: stdout });
// Lines are queued as they arrive, so none is lost between two questions.
const lines = [];
const waiting = [];
let closed = false;
rl.on("line", (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
rl.on("close", () => { closed = true; while (waiting.length) waiting.shift()(null); });
async function ask(q) {
  stdout.write(q);
  const l = lines.length ? lines.shift() : closed ? null : await new Promise((r) => waiting.push(r));
  if (l === null) { console.error("\nהקלט נגמר לפני שהוזנו כל הפרטים."); exit(1); }
  return l;
}

let writeEnv = true;
if (existsSync(ENV_FILE)) {
  const a = (await ask(`${ENV_FILE} כבר קיים. להחליף אותו? (y/N) `)).trim().toLowerCase();
  writeEnv = a === "y" || a === "yes" || a === "כ" || a === "כן";
}

if (writeEnv) {
  console.log("\nפרטי פרויקט הבדיקה (TEST) ב-Supabase:");
  console.log("Supabase → shemer-projects-TEST → Project Settings → API Keys → Legacy API keys\n");

  let url = "";
  for (;;) {
    url = (await ask(`Project URL [Enter = ${TEST_URL}]: `)).trim().replace(/\/+$/, "") || TEST_URL;
    if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) { console.log("  הכתובת לא נראית נכונה, נסה שוב."); continue; }
    if (url.includes(LIVE_REF)) { console.log("  זה פרויקט הלקוחות האמיתי (LIVE). כאן משתמשים רק בפרויקט הבדיקה."); continue; }
    break;
  }

  let key = "";
  for (;;) {
    key = (await ask("anon key (מתחיל ב-eyJ): ")).trim();
    if (!key.startsWith("eyJ")) { console.log("  צריך את המפתח הישן מסוג anon (eyJ...), לא sb_publishable_ ולא service_role."); continue; }
    try {
      const role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role;
      if (role !== "anon") { console.log(`  זה מפתח מסוג ${role}. צריך את מפתח ה-anon בלבד.`); continue; }
    } catch { console.log("  המפתח לא תקין, העתק אותו שוב במלואו."); continue; }
    break;
  }

  writeFileSync(ENV_FILE, `# Local development — TEST project only. Not committed (*.local is in .gitignore).\nVITE_SUPABASE_URL=${url}\nVITE_SUPABASE_ANON_KEY=${key}\n# Show the projects module locally, as on the live site.\nVITE_PROJECTS_MODULE=true\n`);
  console.log(`✔ נכתב ${ENV_FILE}`);
}
rl.close();

console.log("\nהכל מוכן. להפעלת האתר:  npm run dev");
console.log("ואז לפתוח בדפדפן:        http://localhost:8080");
