/**
 * The PDF check page.
 *
 * Builds a sample report of each type the way the app starts one
 * (newReport), fills it with the kind of content that breaks a layout —
 * long findings, many rows, photos of several shapes, a signature — and
 * makes the PDF with the same code the editor uses. Every page is shown as
 * the image that goes into the file, so a page can be looked at exactly as
 * a client will see it.
 *
 *   ?type=general_safety      one type (default: every type)
 *   ?items=12                 how many findings to fill (default 8)
 *   ?empty=1                  leave the report as newReport makes it
 *
 * When it is done, window.__pdfQa holds the result of each type.
 */
import "@/index.css";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { PrintableReport } from "@/components/PrintableReport";
import { generateReportPdf } from "@/lib/pdf-generate";
import { buildPdfFileName } from "@/lib/pdf";
import { newReport } from "@/lib/storage";
import { DEFAULT_SETTINGS, SURVEY_TYPES, type ConsultantSettings, type SurveyReport, type SurveyType } from "@/lib/types";

type Result = { type: SurveyType; label: string; pages: number; fileKb: number; ms: number; error?: string };
declare global {
  interface Window { __pdfQa?: { done: boolean; results: Result[] } }
}

const params = new URLSearchParams(location.search);
const onlyType = params.get("type") as SurveyType | null;
const itemCount = Math.max(1, Number(params.get("items") ?? 8));
const leaveEmpty = params.get("empty") === "1";

const LONG =
  "נמצא כי המעבר בין החניה לכניסה הראשית אינו רציף: יש מדרגה בגובה 4 ס\"מ ללא שיפוע, " +
  "והריצוף לאורך כשמונה מטרים סדוק ומתפורר. נדרש לבצע שיפוע בהתאם לתקן, להחליף את הריצוף " +
  "ולסמן את שולי המעבר בפס מנוגד. עד לביצוע התיקון יש לגדר את המקום ולהציב שילוט אזהרה.";

/** A photograph stand-in: a coloured block with its size written on it. */
function photo(w: number, h: number, n: number): string {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, `hsl(${(n * 47) % 360} 45% 55%)`);
  grad.addColorStop(1, `hsl(${(n * 47 + 60) % 360} 45% 35%)`);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  g.fillStyle = "#fff"; g.font = `bold ${Math.round(h / 8)}px sans-serif`; g.textAlign = "center";
  g.fillText(`תמונה ${n} · ${w}×${h}`, w / 2, h / 2);
  return c.toDataURL("image/jpeg", 0.8);
}

/** A signature stand-in: a scribble on transparent ground. */
function signature(): string {
  const c = document.createElement("canvas");
  c.width = 400; c.height = 160;
  const g = c.getContext("2d")!;
  g.strokeStyle = "#1a3a8a"; g.lineWidth = 4; g.beginPath(); g.moveTo(30, 110);
  for (let x = 30; x < 370; x += 20) g.quadraticCurveTo(x + 10, 30 + ((x * 7) % 90), x + 20, 100 - ((x * 3) % 40));
  g.stroke();
  return c.toDataURL("image/png");
}

const today = new Date().toISOString().slice(0, 10);
const settings: ConsultantSettings = {
  ...DEFAULT_SETTINGS,
  companyName: "שמר בטיחות יועצים",
  consultantName: "יועץ לדוגמה",
  license: "12345",
  phone: "050-0000000",
  email: "qa@example.test",
  address: "רחוב הדוגמה 1, תל אביב",
};

function sample(type: SurveyType): SurveyReport {
  const r = newReport(type);
  if (leaveEmpty) return r;
  const shapes: [number, number][] = [[1600, 1200], [1200, 1600], [1920, 1080], [1000, 1000]];
  const statuses = ["non_compliant", "compliant", "not_applicable", "pending"] as const;
  const items = [...r.items];
  while (items.length < itemCount) items.push({ ...items[items.length - 1], id: `qa-${items.length}`, title: "" });
  r.items = items.map((it, i) => {
    if (i >= itemCount) return it;
    const [w, h] = shapes[i % shapes.length];
    return {
      ...it,
      // Accessibility and education print only the findings switched on
      // (lib/finding-selection); the filled ones are, the rest stay as opened.
      included: true,
      title: it.title || (i === 2 ? `ממצא ${i + 1}: ${LONG.slice(0, 120)}` : `ממצא ${i + 1}: מעבר נגיש מהחניה לכניסה`),
      status: statuses[i % statuses.length],
      notes: it.notes || LONG,
      fieldNotes: i % 2 === 0 ? LONG : "",
      estimatedCost: 1200 * (i + 1),
      quantity: (i % 3) + 1,
      priority: (i % 3) as 0 | 1 | 2,
      photo: photo(w, h, i + 1),
      photos: i % 3 === 0 ? [photo(1600, 1200, i + 101)] : undefined,
    };
  });
  Object.assign(r, {
    placeName: "מבנה לדוגמה לבדיקת הדפסה",
    clientName: "לקוח לדוגמה בע\"מ",
    address: "רחוב הדוגמה 12, תל אביב-יפו",
    city: "תל אביב-יפו",
    surveyDate: today,
    signatureDate: today,
    coverPhoto: photo(1600, 1000, 0),
    generalNotes: `${LONG}\n\n${LONG}`,
    signatureDataUrl: signature(),
    signatureImage: signature(),
    signatureConsultantName: settings.consultantName,
  });
  return r;
}

async function draw(type: SurveyType, label: string, out: HTMLElement): Promise<Result> {
  const started = performance.now();
  const section = document.createElement("section");
  section.dataset.type = type;
  section.innerHTML = `<h2>${label} <small>(${type})</small></h2><p class="status">מכין…</p><div class="pages"></div>`;
  out.appendChild(section);
  const status = section.querySelector(".status")!;
  const mount = document.createElement("div");
  Object.assign(mount.style, { position: "fixed", top: "100vh", left: "0", pointerEvents: "none" });
  document.body.appendChild(mount);
  const root = createRoot(mount);
  try {
    const report = sample(type);
    let element: HTMLDivElement | null = null;
    flushSync(() => root.render(<PrintableReport ref={(el) => { element = el; }} report={report} settings={settings} />));
    // A timer, not two animation frames as the app waits: in a hidden tab
    // animation frames never come, and the page would stop here.
    await new Promise<void>((r) => setTimeout(r, 100));
    const { file, pages } = await generateReportPdf(element, buildPdfFileName(report), { download: false });
    const pagesBox = section.querySelector(".pages")!;
    pages.forEach((src, i) => {
      const fig = document.createElement("figure");
      fig.innerHTML = `<img alt="עמוד ${i + 1}" src="${src}"><figcaption>עמוד ${i + 1} מתוך ${pages.length}</figcaption>`;
      pagesBox.appendChild(fig);
    });
    // Each page also to qa/pdf/out/<type>/, through the check page's server.
    for (let i = 0; i < pages.length; i++) {
      await fetch("/__save", { method: "POST", body: JSON.stringify({ type, page: i + 1, dataUrl: pages[i] }) }).catch(() => {});
    }
    const res = { type, label, pages: pages.length, fileKb: Math.round(file.size / 1024), ms: Math.round(performance.now() - started) };
    status.textContent = `${res.pages} עמודים · ${res.fileKb} KB · ${(res.ms / 1000).toFixed(1)} שניות`;
    return res;
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    status.textContent = `שגיאה: ${error}`;
    section.classList.add("failed");
    return { type, label, pages: 0, fileKb: 0, ms: Math.round(performance.now() - started), error };
  } finally {
    root.unmount();
    mount.remove();
  }
}

const style = document.createElement("style");
style.textContent = `
  /* Only under #qa: the report is drawn on this same page, and a rule for
     section, h2 or figure would reach into it and move its pages. */
  body { margin: 0; background: #e9edf2; }
  #qa { padding: 24px; font-family: system-ui, sans-serif; color: #1b2330; }
  #qa > h1 { font-size: 22px; margin: 0 0 4px; }
  #qa > section { margin: 32px 0; }
  #qa > section.failed h2 { color: #b42318; }
  #qa > section > h2 { font-size: 18px; margin: 0; } #qa > section > h2 small { font-weight: 400; color: #5b6575; }
  #qa .status { margin: 4px 0 12px; color: #5b6575; }
  #qa .pages { display: flex; flex-wrap: wrap; gap: 16px; }
  #qa .pages > figure { margin: 0; width: 420px; }
  #qa .pages > figure img { width: 100%; display: block; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.2); }
  #qa .pages > figure figcaption { font-size: 12px; color: #5b6575; margin-top: 4px; text-align: center; }
`;
document.head.appendChild(style);

const host = document.getElementById("qa")!;
host.innerHTML = `<h1>בדיקת דוחות PDF</h1><p>דוחות לדוגמה, מודפסים בקוד של האפליקציה. כל תמונה היא עמוד כפי שהוא נכנס לקובץ.</p>`;
window.__pdfQa = { done: false, results: [] };
(async () => {
  await document.fonts.ready;
  const types = SURVEY_TYPES.filter((t) => !onlyType || t.id === onlyType);
  for (const t of types) window.__pdfQa!.results.push(await draw(t.id, t.label, host));
  window.__pdfQa!.done = true;
  document.title = "בדיקת דוחות PDF · הסתיים";
})();
