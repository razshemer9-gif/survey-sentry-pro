#!/usr/bin/env node
// Time "הפק PDF" from the click to the finished file, in the previous app
// version and in this one, on the same reports, under emulated network and
// phone conditions (Chrome DevTools throttling), against TEST.
//
//   old app: a checkout of main served on :8081; new app: this branch on :8080
//   E2E_PW=... NODE_USE_ENV_PROXY=1 node scripts/pdf-timing.mjs <outDir> <photoDir>
//
// Every run in the new app makes a NEW final PDF version (the report's
// notes are changed before each run), so the stored-copy shortcut for an
// identical report never flatters the numbers.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const URL_ = "https://lbyunqijwtwviothfwnh.supabase.co";
const KEY = "sb_publishable_JLXODEVN8J4K-0o_1l8Gig_P_0pqxkU";
const PW = process.env.E2E_PW;
const [OUT = "/tmp/pdf-timing", PHOTOS] = process.argv.slice(2);
if (!PW || !PHOTOS) throw new Error("E2E_PW and a photo directory are required");
mkdirSync(OUT, { recursive: true });
const APPS = { old: process.env.OLD_APP || "http://127.0.0.1:8081", new: process.env.NEW_APP || "http://127.0.0.1:8080" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const photo = (i) => `data:image/jpeg;base64,${readFileSync(`${PHOTOS}/photo${(i % 3) + 1}.jpg`).toString("base64")}`;
const mbps = (m) => (m * 1e6) / 8; // bytes per second

// CPU 4x slower than this machine: roughly a mid-range phone.
const PROFILES = [
  { name: "fast", label: "רשת מהירה", cpu: 4, net: null },
  { name: "4g", label: "4G סביר (12/4 Mbps, 50ms)", cpu: 4, net: { down: mbps(12), up: mbps(4), latency: 50 } },
  { name: "3g", label: "3G (1.6/0.75 Mbps, 150ms)", cpu: 4, net: { down: mbps(1.6), up: mbps(0.75), latency: 150 } },
  { name: "weak", label: "סלולרי חלש (0.8/0.3 Mbps, 300ms)", cpu: 4, net: { down: mbps(0.8), up: mbps(0.3), latency: 300 } },
].filter((p) => !process.env.PROFILES || process.env.PROFILES.split(",").includes(p.name));

const c = createClient(URL_, KEY, { auth: { persistSession: false } });
const { data: auth, error: authErr } = await c.auth.signInWithPassword({ email: "e2e-worker@test.invalid", password: PW });
if (authErr) throw authErr;
const me = auth.user.id;

function report(name, findings) {
  const now = Date.now();
  const id = randomUUID();
  return {
    id, device_id: me, created_at: now, updated_at: now,
    data: {
      id, createdAt: now, updatedAt: now, surveyType: "general_safety", surveyDate: "2026-12-13",
      placeName: name, address: "רחוב המדידה 1", city: "גבעת שמואל", clientName: "לקוח מדידה", generalNotes: "run 0",
      items: Array.from({ length: findings }, (_, i) => ({
        id: randomUUID(), title: `ממצא ${i + 1}`, status: "non_compliant", estimatedCost: 0,
        notes: "יש לתקן בהתאם לתקן", fieldNotes: `תיאור מצב קיים ${i + 1}`, photo: photo(i),
      })),
    },
  };
}
const REPORTS = [
  { name: "small", label: "דוח קטן (3 ממצאים עם תמונות)", row: report("מדידה — דוח קטן", 3) },
  { name: "large", label: "דוח גדול (40 ממצאים עם תמונות)", row: report("מדידה — דוח גדול", 40) },
].filter((r) => !process.env.REPORTS || process.env.REPORTS.split(",").includes(r.name));
for (const r of REPORTS) {
  const { error } = await c.from("reports").insert(r.row);
  if (error) throw error;
}

const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined;
const browser = await chromium.launch({ proxy });
let run = 0;

async function once(app, rep, profile) {
  // A change made elsewhere, so the new app has to make a new version.
  const now = Date.now();
  const { data: cur } = await c.from("reports").select("data").eq("id", rep.row.id).single();
  await c.from("reports").update({ data: { ...cur.data, generalNotes: `run ${++run}`, updatedAt: now }, updated_at: now })
    .eq("id", rep.row.id);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, locale: "he-IL" });
  const page = await ctx.newPage();
  await page.goto(`${APPS[app]}/#/auth`);
  await page.fill('input[type="email"]', "e2e-worker@test.invalid");
  await page.fill('input[type="password"]', PW);
  await page.click('button[type="submit"]');
  await page.waitForSelector("text=יצירת דוח חדש", { timeout: 30_000 });
  const tOpen = Date.now();
  await page.goto(`${APPS[app]}/#/report/${rep.row.id}`);
  try {
    await page.waitForSelector("text=הפק PDF", { timeout: 180_000 });
  } catch (err) {
    await page.screenshot({ path: `${OUT}/${app}-${rep.name}-${profile.name}-open-timeout.png` }).catch(() => {});
    await ctx.close();
    return { ms: null, bytes: null, error: `editor did not open: ${String(err?.message ?? err).split("\n")[0]}`, openMs: null };
  }
  const openMs = Date.now() - tOpen;
  // The PDF engine is a separate chunk the installed app already holds; load
  // it before throttling so the dev server's module loading is not timed.
  await page.evaluate(() => import("/src/lib/pdf-generate.ts"));
  // The same for the library that makes the light copy (new app only).
  if (app === "new") await page.evaluate(() => import("/src/lib/pdf-light.ts").then((m) => m.preloadLightPdf?.()));
  await sleep(6000); // loaded, photos decoded, background sync settled
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
  if (profile.net) {
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false, latency: profile.net.latency, downloadThroughput: profile.net.down, uploadThroughput: profile.net.up,
    });
  }
  const t0 = Date.now();
  let ms = null, bytes = null, error = null, steps = null;
  await page.evaluate(() => performance.clearResourceTimings());
  try {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 600_000 }), page.click("text=הפק PDF")]);
    const file = `${OUT}/${app}-${rep.name}-${profile.name}.pdf`;
    await d.saveAs(file);
    ms = Date.now() - t0;
    bytes = readFileSync(file).length;
    steps = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter((e) => e.name.includes("supabase.co") && e.startTime > 0)
      .map((e) => ({ url: e.name.replace(/^https:\/\/[^/]+/, "").split("?")[0], ms: Math.round(e.duration),
                     server: (e.serverTiming ?? []).map((s) => `${s.name}=${Math.round(s.duration)}`).join(" ") }))
      .slice(-4));
  } catch (err) {
    error = String(err?.message ?? err).split("\n")[0];
    // What the person saw, and how the production request ended.
    const toasts = await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => []);
    const fn = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter((e) => e.name.includes("report-pdf"))
      .map((e) => `${Math.round(e.startTime / 1000)}s+${Math.round(e.duration / 1000)}s status=${e.responseStatus ?? "?"}`)).catch(() => []);
    error += ` | toasts: ${JSON.stringify(toasts)} | report-pdf: ${fn.join(", ") || "none finished"}`;
  }
  await ctx.close();
  return { ms, bytes, error, steps, openMs };
}

const results = [];
for (const rep of REPORTS) {
  for (const profile of PROFILES) {
    for (const app of (process.env.ONLY_APP ? [process.env.ONLY_APP] : ["old", "new"])) {
      const r = await once(app, rep, profile);
      results.push({ report: rep.name, reportLabel: rep.label, profile: profile.name, profileLabel: profile.label, app, ...r });
      console.log(`${rep.name.padEnd(6)} ${profile.name.padEnd(5)} ${app}: ${r.error ?? `${(r.ms / 1000).toFixed(1)} s, ${(r.bytes / 1e6).toFixed(2)} MB (opened in ${(r.openMs / 1000).toFixed(1)} s)`}`
        + (app === "new" && r.steps ? `  ${r.steps.map((x) => `${x.url.split("/").pop()} ${x.ms}ms ${x.server}`).join(" | ")}` : ""));
      writeFileSync(`${OUT}/timing.json`, JSON.stringify(results, null, 2));
    }
  }
}
await browser.close();
// The measurement reports stay in TEST, deleted (soft) like any other.
for (const rep of REPORTS) await c.from("reports").delete().eq("id", rep.row.id);
