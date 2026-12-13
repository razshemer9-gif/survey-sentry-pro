// The one road to a final report PDF, for every report type and every
// screen that makes one (the editor, and sending several from the list).
//
// The pages are still drawn here, on the device, exactly as before. What
// changed is what happens to them: the file is never handed to the
// consultant as drawn. It goes to the server (supabase/functions/report-pdf),
// which checks it, keeps the original, records who made it and when, and
// sends back the final file - and only that file is shown, shared or
// downloaded. Drawing the pages and sending the report to the server run at
// the same time, so the extra step costs little more than one upload.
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
import { readinessMessage, reportReadiness } from "./report-rules";
import { SurveyReport } from "./types";
import type { PdfResult } from "./pdf-generate";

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
}

export interface FinalPdfRequest {
  report: SurveyReport;
  /**
   * Draws the report's pages and returns them as a PDF. Must not hand the
   * file to the browser itself - only the final file may be downloaded.
   */
  draw: () => Promise<PdfResult>;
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

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

function functionUrl(action: string): string {
  if (!supabaseConfig.ok) throw new Error("no server configured");
  return `${supabaseConfig.url.replace(/\/$/, "")}/functions/v1/report-pdf?action=${action}`;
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
  const [drawn, pushed] = await Promise.all([req.draw(), pushReportNow(saved.id, saved.updatedAt)]);
  if (pushed === "offline") {
    throw new FinalPdfRefused("הפקת PDF סופי דורשת חיבור לאינטרנט. הדוח נשמר במכשיר — נסו שוב כשיש קליטה.");
  }
  if (pushed === "stale") {
    throw new FinalPdfRefused("הדוח נערך במכשיר אחר בינתיים. נטענה הגרסה העדכנית — יש לבדוק אותה ולהפיק שוב.");
  }
  if (pushed === "gone") throw new FinalPdfRefused("הדוח לא נמצא בשרת.");

  const drawnBytes = await bytesOf(drawn.file);
  const res = await callReportPdf("finalize", drawnBytes, {
    "Content-Type": "application/pdf",
    "x-report-id": saved.id,
    "x-report-updated-at": String(saved.updatedAt),
    "x-accept-append": "1",
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({})) as { error?: string; message?: string; missing?: string[] };
    if (problem.error === "incomplete") throw new FinalPdfRefused(problem.message ?? "הדוח אינו מלא", problem.missing ?? []);
    if (problem.error === "not_synced") throw new FinalPdfRefused("הדוח עדיין לא סונכרן עם השרת. נסו שוב בעוד רגע.");
    if (problem.error === "changed_during_production") {
      throw new FinalPdfRefused("פרטי הדוח השתנו בזמן ההפקה, ולכן ה-PDF לא הופק. נסו שוב.");
    }
    if (problem.error === "deleted") throw new FinalPdfRefused("הדוח נמחק.");
    if (res.status === 401) throw new FinalPdfRefused("יש להתחבר מחדש כדי להפיק PDF");
    throw new Error(`report-pdf ${res.status} ${problem.error ?? ""}`);
  }
  const body = new Uint8Array(await res.arrayBuffer());
  let finalBytes: Uint8Array;
  if (res.headers.get("x-pdf-mode") === "append") {
    finalBytes = new Uint8Array(drawnBytes.length + body.length);
    finalBytes.set(drawnBytes, 0);
    finalBytes.set(body, drawnBytes.length);
  } else {
    finalBytes = body;
  }
  // The file in hand must be the very file the server kept.
  const expected = res.headers.get("x-pdf-sha256");
  if (!expected || (await sha256Hex(finalBytes)) !== expected) {
    throw new Error("the final PDF did not arrive intact");
  }
  const file = new File([finalBytes as BlobPart], drawn.file.name, { type: "application/pdf" });
  if (req.download) triggerDownload(file);
  return { file, pages: drawn.pages, versionNo: Number(res.headers.get("x-pdf-version-no")) || 0 };
}
