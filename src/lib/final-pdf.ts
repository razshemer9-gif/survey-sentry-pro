// The one road to a final report PDF, for every report type and every
// screen that makes one (the editor, and sending several from the list).
//
// The pages are still drawn here, on the device, exactly as before. What
// changed is what happens to them: the file is never handed to the
// consultant as drawn. It goes to the server (supabase/functions/report-pdf),
// which checks it, keeps the original, records who made it and when, and
// sends back the final file - and only that file is shown, shared or
// downloaded. Drawing the pages and sending the report to the server run at
// the same time.
//
// What is sent is a light copy of the file (lib/pdf-light.ts: the images
// replaced by their SHA-256), so a final PDF is issued in seconds even on a
// weak connection; the server sends back only its marks, which go after the
// file. The whole drawn file follows in the background
// (lib/pdf-upload-queue.ts) and is stored in the archive when it arrives.
// A file that cannot be lightened is sent whole, as before.
//
// The rules a Worker must meet (supabase/functions/_shared/report-rules.ts)
// are checked here first, only to say at once what is missing; the server
// enforces them whatever this file does.
import { supabase } from "./supabase";
import { supabaseConfig } from "./supabase-config";
import { saveReport } from "./storage";
import { getCachedReport } from "./offline-db";
import { currentUserId } from "./current-user";
import { reportContentDiffers } from "./draft-reports";
import { pushReportNow } from "./sync-engine";
import { isNumberedType, readinessMessage, reportReadiness } from "./report-rules";
import { SurveyReport } from "./types";
import type { PdfResult } from "./pdf-generate";
import { makeLightPdf, preloadLightPdf, sha256Hex } from "./pdf-light";
import { enqueuePdfUpload, flushPdfUploads } from "./pdf-upload-queue";

/** A PDF that was not made, with the reason in words for the consultant. */
export class FinalPdfRefused extends Error {
  constructor(message: string, public readonly missing: string[] = []) {
    super(message);
    this.name = "FinalPdfRefused";
  }
}

export interface FinalPdf extends PdfResult {
  /** Which stored version this is (1 for the first PDF of the report). */
  versionNo: number;
  /** The report's number, printed in this file; null for a type without numbers. */
  reportNo: string | null;
}

export interface FinalPdfRequest {
  report: SurveyReport;
  /**
   * Draws the report's pages and returns them as a PDF. Must not hand the
   * file to the browser itself - only the final file may be downloaded.
   * `reportNo` is printed on them and opens the file's name; null: neither.
   */
  draw: (reportNo: string | null) => Promise<PdfResult>;
  /** The number the server already gave this report, if it has one. */
  reportNo?: string | null;
  /** Workers must meet the completeness rules; owner and admin need not. */
  restricted: boolean;
  /** Hand the final file to the browser (a desktop's download). */
  download?: boolean;
}

/** What is still missing before a Worker may produce this report, or null. */
export function finalPdfBlocker(report: SurveyReport, restricted: boolean): FinalPdfRefused | null {
  if (!restricted) return null;
  const readiness = reportReadiness(report);
  return readiness.ready ? null : new FinalPdfRefused(readinessMessage(readiness), readiness.missing);
}

/** A file's bytes - FileReader where Blob.arrayBuffer is missing (older iOS). */
function bytesOf(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Where the PDF service runs: beside the database (both projects are in
 * Sydney). Left to itself it runs near the phone, in Europe, and each of its
 * few database steps then crosses the world: about 1.2 s for an issue instead
 * of 0.5 s (measured 22.12.2026). The owner: producing must not get slower.
 */
export const REPORT_PDF_REGION = "ap-southeast-2";

function functionUrl(action: string): string {
  if (!supabaseConfig.ok) throw new Error("no server configured");
  return `${supabaseConfig.url.replace(/\/$/, "")}/functions/v1/report-pdf?action=${action}&forceFunctionRegion=${REPORT_PDF_REGION}`;
}

/**
 * Wakes the PDF service while the pages are drawn, so a service that has been
 * idle does not start up only when the file is ready (up to 4 s). Answered
 * with a refusal, which is all it is for: nothing is read or written.
 */
function wakeReportPdf(): void {
  if (!supabaseConfig.ok) return;
  supabase.auth.getSession().then(({ data }) => {
    const token = data.session?.access_token;
    if (!token || !supabaseConfig.ok) return;
    return fetch(functionUrl("wake"), { method: "GET", headers: { Authorization: `Bearer ${token}`, apikey: supabaseConfig.key } });
  }).catch(() => { /* only a head start */ });
}

/** Calls the PDF service as the signed-in user. */
export async function callReportPdf(action: string, body: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token || !supabaseConfig.ok) throw new FinalPdfRefused("יש להתחבר מחדש כדי להפיק PDF");
  return fetch(functionUrl(action), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, apikey: supabaseConfig.key, ...headers },
    body,
  });
}

function triggerDownload(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/** Two animation frames: React has committed what a save changed on screen. */
function nextFrames(): Promise<void> {
  if (typeof requestAnimationFrame !== "function") return Promise.resolve();
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

export async function produceFinalPdf(req: FinalPdfRequest): Promise<FinalPdf> {
  const blocker = finalPdfBlocker(req.report, req.restricted);
  if (blocker) throw blocker;
  // Needed once the pages are drawn: fetched meanwhile.
  preloadLightPdf();
  wakeReportPdf();

  // The server must hold exactly the copy the pages are drawn from. It is
  // saved on the device first, as it always was before drawing: saving
  // re-renders the editor, and the page must not change while it is being
  // drawn. Sending it to the server then runs while the pages are drawn.
  // A report already saved as it stands (the usual case: autosave ran) is
  // not saved again - a new save would give it a new time and send the
  // whole report, photographs included, to the server once more.
  // The copy on the device only: nothing is fetched.
  const stored = await currentUserId().then((u) => getCachedReport(req.report.id, u)).catch(() => undefined);
  const saved = stored && !reportContentDiffers(stored, req.report) ? stored : await saveReport(req.report);
  await nextFrames();
  // A report produced before has its number, and is drawn while it is sent.
  // The first production waits for the report to arrive and for its number:
  // the number is part of the pages. A type without numbers never waits.
  const sending = pushReportNow(saved.id, saved.updatedAt);
  let reportNo: string | null = null;
  let drawn: PdfResult | undefined;
  let pushed: Awaited<typeof sending>;
  if (!isNumberedType(req.report.surveyType) || req.reportNo) {
    reportNo = isNumberedType(req.report.surveyType) ? req.reportNo ?? null : null;
    [drawn, pushed] = await Promise.all([req.draw(reportNo), sending]);
  } else {
    pushed = await sending;
  }
  if (pushed === "offline") {
    throw new FinalPdfRefused("הפקת PDF סופי דורשת חיבור לאינטרנט. הדוח נשמר במכשיר — נסו שוב כשיש קליטה.");
  }
  if (pushed === "stale") {
    throw new FinalPdfRefused("הדוח נערך במכשיר אחר בינתיים. נטענה הגרסה העדכנית — יש לבדוק אותה ולהפיק שוב.");
  }
  if (pushed === "gone") throw new FinalPdfRefused("הדוח לא נמצא בשרת.");

  const which: Which = { id: saved.id, updatedAt: saved.updatedAt, reportNo };
  if (!drawn) {
    which.reportNo = reportNo = await reserveNumber(which);
    drawn = await req.draw(reportNo);
  }
  const drawnBytes = await bytesOf(drawn.file);
  const light = await makeLightPdf(drawnBytes).catch((err) => {
    console.warn("[final-pdf] light copy not made, sending the whole file", err);
    return null;
  });
  const out = light ? await issueFromLight(which, drawnBytes, light) : await finalizeWhole(which, drawnBytes);
  const file = new File([out.bytes as BlobPart], drawn.file.name, { type: "application/pdf" });
  if (req.download) triggerDownload(file);
  return { file, pages: drawn.pages, versionNo: out.versionNo, reportNo };
}

/** A refusal from the PDF service, in words for the consultant. */
async function refusalOf(res: Response): Promise<Error> {
  const problem = await res.json().catch(() => ({})) as { error?: string; message?: string; missing?: string[] };
  if (problem.error === "incomplete") return new FinalPdfRefused(problem.message ?? "הדוח אינו מלא", problem.missing ?? []);
  if (problem.error === "not_synced") return new FinalPdfRefused("הדוח עדיין לא סונכרן עם השרת. נסו שוב בעוד רגע.");
  if (problem.error === "changed_during_production") {
    return new FinalPdfRefused("פרטי הדוח השתנו בזמן ההפקה, ולכן ה-PDF לא הופק. נסו שוב.");
  }
  if (problem.error === "number_needed") return new FinalPdfRefused("יצאה גרסה חדשה של האפליקציה. יש לרענן ולהפיק שוב.");
  if (problem.error === "deleted") return new FinalPdfRefused("הדוח נמחק.");
  if (res.status === 401) return new FinalPdfRefused("יש להתחבר מחדש כדי להפיק PDF");
  return new Error(`report-pdf ${res.status} ${problem.error ?? ""}`);
}

type Which = { id: string; updatedAt: number; reportNo: string | null };

const numberHeader = (which: Which): Record<string, string> => (which.reportNo ? { "x-report-number": which.reportNo } : {});

/** The number this report is about to be printed with. Asked again, the same one. */
async function reserveNumber(which: Which): Promise<string> {
  const res = await callReportPdf("reserve", "", { "x-report-id": which.id, "x-report-updated-at": String(which.updatedAt) });
  if (!res.ok) throw await refusalOf(res);
  const { report_no } = await res.json() as { report_no: string | null };
  if (!report_no) throw new Error("the server gave this report no number");
  return report_no;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** The light road: the marks come back at once, the whole file goes to the archive in the background. */
async function issueFromLight(which: Which, drawnBytes: Uint8Array, light: NonNullable<Awaited<ReturnType<typeof makeLightPdf>>>) {
  const res = await callReportPdf("issue", light.light as BodyInit, {
    "Content-Type": "application/pdf",
    "x-report-id": which.id,
    "x-report-updated-at": String(which.updatedAt),
    "x-original-length": String(light.shape.length),
    "x-original-xref": String(light.shape.prevXref),
    "x-original-eol": light.shape.endsWithEol ? "1" : "0",
    "x-original-sha256": light.originalSha,
    ...numberHeader(which),
  });
  if (!res.ok) throw await refusalOf(res);
  const tail = new Uint8Array(await res.arrayBuffer());
  const versionId = res.headers.get("x-pdf-version");
  if (!versionId || (await sha256Hex(tail)) !== res.headers.get("x-pdf-tail-sha256")) {
    throw new Error("the final PDF did not arrive intact");
  }
  const bytes = concat(drawnBytes, tail);
  const userId = await currentUserId();
  if (userId) {
    await enqueuePdfUpload({
      versionId, reportId: which.id, userId,
      original: new Blob([drawnBytes as BlobPart], { type: "application/pdf" }),
      finalSha: await sha256Hex(bytes),
    });
    void flushPdfUploads();
  }
  return { bytes, versionNo: Number(res.headers.get("x-pdf-version-no")) || 0 };
}

/** The whole file to the server, the final file back (a file that could not be lightened). */
async function finalizeWhole(which: Which, drawnBytes: Uint8Array) {
  const res = await callReportPdf("finalize", drawnBytes as BodyInit, {
    "Content-Type": "application/pdf",
    "x-report-id": which.id,
    "x-report-updated-at": String(which.updatedAt),
    "x-accept-append": "1",
    ...numberHeader(which),
  });
  if (!res.ok) throw await refusalOf(res);
  const body = new Uint8Array(await res.arrayBuffer());
  const finalBytes = res.headers.get("x-pdf-mode") === "append" ? concat(drawnBytes, body) : body;
  // The file in hand must be the very file the server kept.
  const expected = res.headers.get("x-pdf-sha256");
  if (!expected || (await sha256Hex(finalBytes)) !== expected) {
    throw new Error("the final PDF did not arrive intact");
  }
  return { bytes: finalBytes, versionNo: Number(res.headers.get("x-pdf-version-no")) || 0 };
}
