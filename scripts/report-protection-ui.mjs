#!/usr/bin/env node
// Drives the real app (a local dev server pointed at TEST) through the
// protection flows, as a Worker, an Admin and the Owner, with screenshots.
//
//   npx vite --port 8080 &   (with .env.development.local -> TEST)
//   E2E_PW=... NODE_USE_ENV_PROXY=1 node scripts/report-protection-ui.mjs [outDir]
import { createRequire } from "node:module";
// Playwright is installed outside the project (it is not a dependency).
const { chromium } = createRequire(import.meta.url)("playwright");
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, readFileSync } from "node:fs";

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const URL_ = "https://lbyunqijwtwviothfwnh.supabase.co";
const KEY = "sb_publishable_JLXODEVN8J4K-0o_1l8Gig_P_0pqxkU";
const PW = process.env.E2E_PW;
const OUT = process.argv[2] || "/tmp/report-protection-ui";
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(email) {
  const c = createClient(URL_, KEY, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: PW });
  if (error) throw error;
  return { c, id: data.user.id };
}
const ownerApi = await api("e2e-owner@test.invalid");
const workerApi = await api("e2e-worker@test.invalid");

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined;
const browser = await chromium.launch({ proxy });

async function session(email, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, locale: "he-IL", ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
  await page.goto(`${APP}/#/auth`);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.hash.startsWith("#/auth"), { timeout: 30_000 });
  await page.waitForSelector("text=יצירת דוח חדש", { timeout: 30_000 });
  return { ctx, page };
}

async function openNew(page, label) {
  await page.click("text=יצירת דוח חדש");
  await page.click(`text=${label}`);
  await page.waitForURL(/#\/report\//, { timeout: 30_000 });
  await page.waitForSelector("text=הפק PDF", { timeout: 30_000 });
  return page.url().split("/report/")[1];
}
const rowOf = async (id) => (await ownerApi.c.from("reports").select("id, data, updated_at, identity_locked_at, deleted_at").eq("id", id).maybeSingle()).data;
const eventsOf = async (id) => (await ownerApi.c.rpc("archive_get_report", { p_id: id })).data?.events ?? [];

// ── Worker ──────────────────────────────────────────────────────────────
const w = await session("e2e-worker@test.invalid");
let id = await openNew(w.page, "סקר בטיחות כללי");
await sleep(5000);
await w.page.click('[aria-label="חזור"]');
await w.page.waitForURL((u) => !u.hash.includes("/report/"), { timeout: 15_000 });
await sleep(3000);
check("Worker: a new report opened and left untouched is not created", !(await rowOf(id)));
const { count: evCount } = await ownerApi.c.from("reports").select("id", { count: "exact", head: true }).eq("id", id);
check("…and leaves no history", (await eventsOf(id)).length === 0 && !evCount);

id = await openNew(w.page, "סקר בטיחות כללי");
await sleep(1500);
check("Worker: still nothing saved before the first change", !(await rowOf(id)));
const firstText = w.page.locator("input:visible").first();
await firstText.click();
await firstText.type("אתר בדיקת ממשק");
// The 3-second autosave, then the background sync.
let saved = null;
for (let i = 0; i < 20 && !saved; i++) { await sleep(1000); saved = await rowOf(id); }
check("Worker: the first real change creates the report", !!saved, saved ? `placeName=${saved.data?.placeName}` : "");

await w.page.click("text=תצוגה");
await w.page.waitForSelector("text=תצוגה מקדימה");
await sleep(800);
await w.page.screenshot({ path: `${OUT}/worker-preview-draft.png` });
const dl = w.page.locator('button:has-text("הורד PDF")');
check("Worker: preview of an incomplete report is marked as a draft and cannot be downloaded", await dl.isDisabled());
check("…and says what is missing", await w.page.locator("text=לא ניתן להפיק PDF סופי לפני שממלאים").count() > 0);
await w.page.keyboard.press("Escape");

await w.page.click("text=הפק PDF");
await sleep(1500);
check("Worker: 'הפק PDF' on an incomplete report gives no PDF", !(await rowOf(id))?.identity_locked_at);

// Fill the rest through the API as the worker (same as typing), then reload.
const cur = await rowOf(id);
const now = Date.now();
await workerApi.c.from("reports").update({ updated_at: now, data: { ...cur.data, address: "רחוב הממשק 5", clientName: "לקוח ממשק", updatedAt: now,
  items: [{ id: "ui-1", title: "מעקה חסר", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "חסר מעקה בגרם המדרגות" }] } }).eq("id", id);
await w.page.reload();
await w.page.waitForSelector("text=הפק PDF", { timeout: 30_000 });
await sleep(1500);
const t0 = Date.now();
const [download] = await Promise.all([
  w.page.waitForEvent("download", { timeout: 120_000 }),
  w.page.click("text=הפק PDF"),
]);
const path = `${OUT}/worker-final.pdf`;
await download.saveAs(path);
const ms = Date.now() - t0;
const bytes = readFileSync(path);
check("Worker: a complete report produces a final PDF (desktop download)", bytes.subarray(0, 5).toString() === "%PDF-", `${(bytes.length / 1e6).toFixed(2)} MB in ${ms} ms`);
check("…that carries the reference code", /SB-[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{6}/.test(bytes.toString("latin1")));
const after = await rowOf(id);
check("…and locks the report's identity", !!after?.identity_locked_at);
await sleep(1000);
await w.page.screenshot({ path: `${OUT}/worker-locked.png` });
check("Worker: the lock notice is shown", await w.page.locator("text=נעולים").count() > 0);
const readOnly = await w.page.locator("input[readonly]").count();
check("Worker: identity fields are read-only after the PDF", readOnly >= 2, `${readOnly} read-only fields`);
const ev = (await eventsOf(id)).map((e) => e.action);
// The app refuses an incomplete report itself, before anything is sent, so
// that refusal is not in the server's log (an API attempt is - see
// report-protection-e2e.mjs).
check("History: created → edited → PDF generated", ["report_created", "report_edited", "pdf_generated"].every((a) => ev.includes(a)), ev.join(","));

// The whole file goes to the archive in the background. With the connection
// to the archive cut, the person still gets the final PDF; the file waits on
// the device and is sent when the app is opened again.
const versionsOf = async (rid) => (await ownerApi.c.rpc("archive_get_report", { p_id: rid })).data?.versions ?? [];
await w.page.route((u) => u.href.includes("report-pdf?action=upload"), (r) => r.abort());
await w.page.reload();
await w.page.waitForSelector("text=הפק PDF", { timeout: 30_000 });
await sleep(1500);
const [download2] = await Promise.all([w.page.waitForEvent("download", { timeout: 120_000 }), w.page.click("text=הפק PDF")]);
await download2.saveAs(`${OUT}/worker-final-2.pdf`);
await sleep(3000);
let v2 = (await versionsOf(id)).find((v) => v.version_no === 2);
check("Worker: with the upload cut, the final PDF is still handed out; the archive waits for its file",
      readFileSync(`${OUT}/worker-final-2.pdf`).subarray(0, 5).toString() === "%PDF-" && !!v2 && v2.file_sha256 === null);
await w.page.close();
const w2 = await w.ctx.newPage();
await w2.goto(`${APP}/#/`);
for (let i = 0; i < 30 && !v2?.file_sha256; i++) { await sleep(2000); v2 = (await versionsOf(id)).find((v) => v.version_no === 2); }
const { createHash } = await import("node:crypto");
check("Worker: the app opened again sends the waiting file; the archive holds exactly the PDF handed out",
      v2?.file_sha256 === createHash("sha256").update(readFileSync(`${OUT}/worker-final-2.pdf`)).digest("hex") && v2?.upload_intact === true,
      v2?.file_sha256 ? "arrived" : "still waiting");
await w.ctx.close();

// ── Admin ───────────────────────────────────────────────────────────────
const a = await session("e2e-admin@test.invalid");
await a.page.goto(`${APP}/#/admin/archive`);
await sleep(2500);
check("Admin: the archive address leads back to the home screen", !a.page.url().includes("/admin/archive"));
await a.page.goto(`${APP}/#/settings`);
await sleep(2000);
check("Admin: no archive link in settings", (await a.page.locator("text=ארכיון").count()) === 0);
await a.page.goto(`${APP}/#/`);
await a.page.waitForSelector("text=יצירת דוח חדש", { timeout: 30_000 });
const aid = await openNew(a.page, "סקר בטיחות כללי");
await a.page.click("text=תצוגה");
await a.page.waitForSelector("text=תצוגה מקדימה");
check("Admin: no draft mark and download allowed on an incomplete report", !(await a.page.locator('button:has-text("הורד PDF")').isDisabled()));
await a.page.keyboard.press("Escape");
await a.ctx.close();
await sleep(1500);
check("Admin: an untouched new report is not created either", !(await rowOf(aid)));

// ── Owner ───────────────────────────────────────────────────────────────
const o = await session("e2e-owner@test.invalid");
await o.page.goto(`${APP}/#/settings`);
await o.page.waitForSelector("text=ארכיון", { timeout: 20_000 });
check("Owner: archive link in settings", true);
await o.page.click("text=ארכיון");
await o.page.waitForURL(/admin\/archive/);
await o.page.waitForSelector("text=דוחות", { timeout: 30_000 });
await sleep(2500);
await o.page.screenshot({ path: `${OUT}/owner-archive.png`, fullPage: false });
const allRows = await o.page.locator("[data-archive-row]").count();
// Deleted reports may be older than the first page: ask for them.
await o.page.click('button:has-text("מסננים")');
await o.page.click('[role=combobox]:has-text("כל הסטטוסים")');
await o.page.getByRole("option", { name: "נמחקו", exact: true }).click();
await o.page.click('button:has-text("חיפוש")');
await sleep(2500);
const deletedRows = await o.page.locator("[data-archive-row][data-deleted]").count();
const shownRows = await o.page.locator("[data-archive-row]").count();
check("Owner: the archive lists reports, deleted ones marked", allRows > 0 && deletedRows > 0 && deletedRows === shownRows,
      `${allRows} rows; filter 'נמחקו': ${deletedRows}/${shownRows} marked deleted`);
await o.page.click('button:has-text("מסננים")'); // open
await o.page.click('button:has-text("ניקוי")');
await o.page.click('button:has-text("מסננים")'); // close again
await sleep(1500);
await o.page.click('button:has-text("מסננים")');
await o.page.fill('input[placeholder="מזהה דוח"]', id);
await o.page.click('button:has-text("חיפוש")');
await sleep(2500);
await o.page.locator(`[data-archive-row="${id}"]`).click();
await o.page.waitForSelector("text=גרסאות PDF", { timeout: 20_000 });
await sleep(2000);
await o.page.screenshot({ path: `${OUT}/owner-detail.png` });
check("Owner: detail shows the version and the history", (await o.page.locator("text=גרסה 1").count()) > 0 && (await o.page.locator("text=הופק PDF סופי").count()) > 0);
await o.page.keyboard.press("Escape");
await o.page.setInputFiles('input[type="file"]', path);
await o.page.waitForSelector("text=זהה בדיוק למקור", { timeout: 30_000 }).catch(() => {});
await o.page.screenshot({ path: `${OUT}/owner-check.png`, fullPage: true });
check("Owner: checking the downloaded PDF finds it identical to the original", (await o.page.locator("text=זהה בדיוק למקור").count()) > 0);
await o.ctx.close();

// Phone layout of the archive.
const op = await session("e2e-owner@test.invalid", { width: 390, height: 844 });
await op.page.goto(`${APP}/#/admin/archive`);
await op.page.waitForSelector("text=דוחות", { timeout: 30_000 });
await sleep(2500);
await op.page.screenshot({ path: `${OUT}/owner-archive-phone.png` });
await op.ctx.close();

await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
