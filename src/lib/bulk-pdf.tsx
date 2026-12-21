// Several reports to PDF at once, for sending from the list.
//
// Loaded on demand, like ./pdf-generate: it brings the printable layout and
// the PDF engine with it, and neither belongs in the list's own bundle.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { PrintableReport } from "@/components/PrintableReport";
import { generateReportPdf } from "./pdf-generate";
import { FinalPdfRefused, finalPdfBlocker, produceFinalPdf } from "./final-pdf";
import { buildPdfFileName } from "./pdf";
import { ConsultantSettings, SurveyReport } from "./types";

export interface BulkPdfOptions {
  /** Hand each file to the browser as it is made — a desktop's download. */
  download?: boolean;
  /** Called before each report is drawn, with how many are already done. */
  onProgress?: (done: number, total: number) => void;
  /** A Worker: each report must be complete to be produced (see lib/final-pdf). */
  restricted: boolean;
  /** The number each report already has, by its id (see lib/final-pdf). */
  numbers?: Map<string, string>;
}

export interface BulkPdfResult {
  files: File[];
  /** Reports that could not be drawn; the rest are still made. */
  failed: SurveyReport[];
  /** Reports refused because something is missing, with what is missing. */
  refused: { report: SurveyReport; reason: string }[];
}

/**
 * Draw each report off-screen, exactly as the editor does, and turn it into a
 * PDF. One at a time: html2canvas on a phone holds a page-sized canvas in
 * memory, and five of them at once is how a tab gets killed.
 */
export async function makeReportPdfs(
  reports: SurveyReport[],
  /** One account's settings for all of them, or each report's own — a
   *  report is printed with its author's: see ./report-author-settings. */
  settings: ConsultantSettings | ((report: SurveyReport) => ConsultantSettings),
  options: BulkPdfOptions,
): Promise<BulkPdfResult> {
  const files: File[] = [];
  const failed: SurveyReport[] = [];
  const refused: { report: SurveyReport; reason: string }[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < reports.length; i++) {
    options.onProgress?.(i, reports.length);
    const report = reports[i];
    // Checked before anything is drawn: a refusal costs nothing.
    const blocker = finalPdfBlocker(report, options.restricted);
    if (blocker) {
      refused.push({ report, reason: blocker.message });
      continue;
    }
    // The same mount the editor uses: fixed, just below the viewport, so it
    // is laid out at full size but never seen.
    const mount = document.createElement("div");
    mount.setAttribute("aria-hidden", "true");
    Object.assign(mount.style, { position: "fixed", top: "100vh", left: "0", pointerEvents: "none" });
    document.body.appendChild(mount);
    const root = createRoot(mount);
    try {
      let element: HTMLDivElement | null = null;
      flushSync(() => {
        root.render(<PrintableReport ref={(el) => { element = el; }} report={report} settings={typeof settings === "function" ? settings(report) : settings} />);
      });
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      // The one road to a final PDF, as in the editor (lib/final-pdf).
      const { file } = await produceFinalPdf({
        report,
        restricted: options.restricted,
        download: options.download,
        reportNo: options.numbers?.get(report.id),
        draw: (reportNo) => generateReportPdf(
          element, uniqueName(buildPdfFileName(report, reportNo), usedNames), { download: false, reportNo }),
      });
      files.push(file);
    } catch (err) {
      console.error("[bulk PDF]", report.id, err);
      if (err instanceof FinalPdfRefused) refused.push({ report, reason: err.message });
      else failed.push(report);
    } finally {
      root.unmount();
      mount.remove();
    }
  }
  options.onProgress?.(reports.length, reports.length);
  return { files, failed, refused };
}

/** Two reports of the same site on the same day would share one name, and a
 *  share sheet given two files of one name may drop one of them. */
function uniqueName(name: string, used: Set<string>): string {
  let candidate = name;
  for (let n = 2; used.has(candidate); n++) candidate = name.replace(/\.pdf$/, `-${n}.pdf`);
  used.add(candidate);
  return candidate;
}
