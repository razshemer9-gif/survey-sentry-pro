#!/usr/bin/env node
// A real final PDF from every report type, through the app, as a Worker,
// against TEST. For each type: create it in the app, fill it (identity,
// findings with photographs, the type's own details), produce the final
// PDF with the app's button, and check:
//   - the PDF arrived, carries the reference code on every page;
//   - the identity fields turned read-only (the lock);
//   - the archive holds the same file (same SHA-256) as version 1.
// Writes <out>/<type>.pdf and <out>/results.json for scripts/pdf-mark-check.py.
//
//   npx vite --port 8080 &   (with .env.development.local -> TEST)
//   E2E_PW=... NODE_USE_ENV_PROXY=1 node scripts/report-types-pdf.mjs <outDir> <photoDir>
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const APP = process.env.E2E_APP || "http://127.0.0.1:8080";
const URL_ = "https://lbyunqijwtwviothfwnh.supabase.co";
const KEY = "sb_publishable_JLXODEVN8J4K-0o_1l8Gig_P_0pqxkU";
const PW = process.env.E2E_PW;
const OUT = process.argv[2] || "/tmp/report-types-pdf";
const PHOTOS = process.argv[3];
if (!PW || !PHOTOS) throw new Error("E2E_PW and a photo directory are required");
if (URL_.includes("dkbujtvotivpqyomyhnf")) throw new Error("refusing to run against LIVE");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const photo = (i) => `data:image/jpeg;base64,${readFileSync(`${PHOTOS}/photo${(i % 3) + 1}.jpg`).toString("base64")}`;

async function api(email) {
  const c = createClient(URL_, KEY, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: PW });
  if (error) throw error;
  return { c, id: data.user.id };
}
const owner = await api("e2e-owner@test.invalid");
const worker = await api("e2e-worker@test.invalid");

const TYPES = [
  ["accessibility", "סקר נגישות מתו״ס ושירות"],
  ["education_safety", "סקר בטיחות מוסדות חינוך"],
  ["general_safety", "סקר בטיחות כללי"],
  ["welfare_inspection", "דוח מבדק משרד הרווחה"],
  ["element_stability", "דוח בדיקת יציבות אלמנטים"],
  ["risk_survey", "סקר סיכונים"],
  ["accessibility_form_8", "טופס 8 – חוות דעת מורשה נגישות"],
  ["accessibility_form_8_event", "טופס 8 - חוות דעת מאושרת לאירוע המוני"],
  ["bus_stop_accessibility", "סקר נגישות תחנות אוטובוס"],
  ["safety_controller", "בקר בטיחות"],
];
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;

/** What a consultant would have filled in, on top of what the app created. */
function fill(type, d) {
  const written = (n) => Array.from({ length: n }, (_, i) => ({
    id: randomUUID(), title: `ממצא בדיקה ${i + 1}`, status: "non_compliant", estimatedCost: 0,
    notes: "יש לתקן בהתאם לתקן הרלוונטי", fieldNotes: `תיאור מצב קיים בשטח, ממצא ${i + 1}`, photo: photo(i),
  }));
  const worked = (items, statuses) => items.map((it, i) => i < 3
    ? { ...it, status: statuses[i % statuses.length], fieldNotes: `נבדק בשטח, סעיף ${i + 1}`, photo: photo(i) }
    : it);
  const site = { placeName: `אתר ${type}`, address: "רחוב הבדיקה 10", city: "גבעת שמואל", clientName: "לקוח בדיקה בע״מ" };
  switch (type) {
    case "accessibility":
      return { ...d, ...site, generalNotes: "הערות כלליות לסקר", items: worked(d.items ?? [], ["compliant", "not_applicable", "compliant"]) };
    case "bus_stop_accessibility": {
      const extra = randomUUID();
      const items = worked(d.items ?? [], ["compliant", "non_compliant", "not_applicable"]);
      const extraRows = (d.items ?? []).slice(0, 4).map((it, i) => ({
        ...it, id: randomUUID(), busStopId: extra, status: i === 0 ? "non_compliant" : "compliant",
        ...(i === 0 && { fieldNotes: "אין משטח מוביל", photo: photo(2) }),
      }));
      return {
        ...d, address: "הרצל 5, גבעת שמואל", busStopNumber: "12", clientName: site.clientName,
        placeName: "תחנה 12 — הרצל 5, גבעת שמואל (ועוד תחנה)",
        busStopsMore: [{ id: extra, number: "13", type: "pole", address: "הרצל 20, גבעת שמואל" }],
        items: [...items, ...extraRows], generalNotes: "סיור תחנות",
      };
    }
    case "safety_controller":
      return { ...d, ...site, generalNotes: "ביקור בקר בטיחות", items: worked(d.items ?? [], ["compliant", "non_compliant"]) };
    case "accessibility_form_8":
      return {
        ...d, form8BusinessName: "מסעדת הבדיקה", placeName: "מסעדת הבדיקה", form8BusinessAddress: "רחוב הבדיקה 10, גבעת שמואל",
        form8BusinessOwnerName: "בעל העסק", form8InspectionDataDate: "2026-12-10", form8OpinionDate: "2026-12-13",
        form8FileNumber: "4471", form8LicenseItemNumber: "4.2א", form8LocalAuthority: "גבעת שמואל",
      };
    case "accessibility_form_8_event":
      return {
        ...d, form8EventName: "אירוע הבדיקה", placeName: "אירוע הבדיקה", form8EventAddress: "פארק הבדיקה, גבעת שמואל",
        form8EventDate: "2026-12-20", form8Attendance: "800", form8EventManagerName: "מנהל האירוע",
        form8InspectionDataDate: "2026-12-10", form8OpinionDate: "2026-12-13", form8LocalAuthority: "גבעת שמואל",
      };
    case "education_safety":
      return { ...d, ...site, eduNotes: "הערות למוסד", items: [...(d.items ?? []), ...written(3)] };
    case "welfare_inspection":
      return { ...d, ...site, generalNotes: "סיכום המבדק", items: [...(d.items ?? []), ...written(3)] };
    case "element_stability":
      return { ...d, ...site, elementNotes: "האלמנטים נבדקו חזותית", items: [...(d.items ?? []), ...written(3)] };
    default: // general_safety, risk_survey
      return { ...d, ...site, generalNotes: "הערות כלליות", items: [...(d.items ?? []), ...written(3)] };
  }
}

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined;
const browser = await chromium.launch({ proxy });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, locale: "he-IL" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("  [pageerror]", e.message));
page.on("console", (m) => { if (m.type() === "error") console.log("  [console]", m.text().slice(0, 300)); });
await page.goto(`${APP}/#/auth`);
await page.fill('input[type="email"]', "e2e-worker@test.invalid");
await page.fill('input[type="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForSelector("text=יצירת דוח חדש", { timeout: 30_000 });

const rowOf = async (id) => (await worker.c.from("reports").select("id, data, updated_at, identity_locked_at").eq("id", id).maybeSingle()).data;
const results = [];
for (const [type, label] of TYPES) {
  if (only && !only.includes(type)) continue;
  const r = { type };
  try {
    await page.goto(`${APP}/#/`);
    await page.waitForSelector("text=יצירת דוח חדש", { timeout: 30_000 });
    await page.click("text=יצירת דוח חדש");
    await page.click(`text=${label}`);
    await page.waitForURL(/#\/report\//, { timeout: 30_000 });
    await page.waitForSelector("text=הפק PDF", { timeout: 30_000 });
    const id = page.url().split("/report/")[1];
    r.id = id;
    // A first real change, typed, so the app creates the report.
    const box = page.locator('main input:not([type]):visible, main input[type="text"]:visible, input:not([type]):visible').first();
    await box.click();
    await box.type("א");
    let row = null;
    for (let i = 0; i < 25 && !row; i++) { await sleep(1000); row = await rowOf(id); }
    if (!row) throw new Error("the report was not created");
    // The rest, as the consultant's own account writes it (same as typing).
    const now = Date.now();
    const data = { ...fill(type, row.data), updatedAt: now };
    const { error } = await worker.c.from("reports").update({ data, updated_at: now }).eq("id", id);
    if (error) throw error;
    await page.reload();
    await page.waitForSelector("text=הפק PDF", { timeout: 30_000 });
    await sleep(2500);
    const t0 = Date.now();
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: Number(process.env.PDF_TIMEOUT || 180_000) }),
      page.click("text=הפק PDF"),
    ]);
    const file = `${OUT}/${type}.pdf`;
    await download.saveAs(file);
    r.ms = Date.now() - t0;
    const bytes = readFileSync(file);
    r.bytes = bytes.length;
    r.sha256 = createHash("sha256").update(bytes).digest("hex");
    r.isPdf = bytes.subarray(0, 5).toString() === "%PDF-";
    await sleep(1500);
    r.lockedFields = await page.locator("[data-locked]").count();
    r.lockNotice = (await page.locator("text=נעולים").count()) > 0;
    r.locked = !!(await rowOf(id))?.identity_locked_at;
    if (type === "bus_stop_accessibility") {
      // The additional stop's address: read-only for a Worker after the PDF,
      // and the stop cannot be removed.
      const inp = page.locator('input[value="הרצל 20, גבעת שמואל"]');
      r.stopAddressInputs = await inp.count();
      r.stopAddressReadonly = r.stopAddressInputs > 0 && (await inp.first().getAttribute("readonly")) !== null;
      r.removeStopActions = await page.locator("text=הסר תחנה").count();
    }
    await page.screenshot({ path: `${OUT}/${type}-editor.png` });
    const { data: arch } = await owner.c.rpc("archive_get_report", { p_id: id });
    const v = arch?.versions?.[0];
    r.archiveVersions = arch?.versions?.length ?? 0;
    r.archiveSameFile = v?.file_sha256 === r.sha256;
    r.watermark = v?.watermark_id;
    r.pages = v?.page_count;
    r.ok = r.isPdf && r.locked && r.lockedFields > 0 && r.archiveVersions === 1 && r.archiveSameFile
      && (type !== "bus_stop_accessibility" || (r.stopAddressReadonly && r.removeStopActions === 0));
  } catch (err) {
    r.error = String(err?.message ?? err).split("\n")[0].slice(0, 200);
    r.toasts = await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => []);
    r.ok = false;
    await page.screenshot({ path: `${OUT}/${type}-error.png` }).catch(() => {});
  }
  results.push(r);
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${type}  ${r.error ? `${r.error} ${JSON.stringify(r.toasts ?? [])}` : `${r.pages}p ${(r.bytes / 1e6).toFixed(2)}MB ${r.ms}ms locked-fields=${r.lockedFields} archive=${r.archiveSameFile}${r.stopAddressInputs !== undefined ? ` stop-address-readonly=${r.stopAddressReadonly} remove-stop=${r.removeStopActions}` : ""}`}`);
}
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
await browser.close();
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} report types passed`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
