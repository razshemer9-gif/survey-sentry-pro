// Pure PDF-related helpers — NO heavy imports here.
// The actual generator (jsPDF + html2canvas) lives in ./pdf-generate and is
// loaded on demand via dynamic import, so it stays out of the initial bundle.
import { getSurveyType, SurveyReport } from "./types";
import { formatCurrency, formatHebrewDate } from "./image";

/**
 * Phone/tablet detection, used both for the canvas limits in ./pdf-generate
 * and for choosing the share sheet over a download.
 *
 * iPadOS 13+ reports itself as "Macintosh", so the user-agent test alone
 * misses every iPad — the touch-point check is what catches them.
 */
export function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) return true;
  return /Mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}

/**
 * Whether this phone can hand PDF files to the OS share sheet — the send
 * step. Asked once, since the answer cannot change mid-session.
 */
let shareFilesProbe: boolean | undefined;
export function canShareFiles(): boolean {
  if (shareFilesProbe === undefined) {
    shareFilesProbe = isMobileDevice()
      && typeof File !== "undefined"
      && !!navigator.canShare?.({ files: [new File([new Blob([])], "x.pdf", { type: "application/pdf" })] });
  }
  return shareFilesProbe;
}

/**
 * Reduce arbitrary user text to characters that survive a file name intact.
 *
 * The previous filter kept the whole Hebrew Unicode block (U+0590–U+05FF),
 * which is far more than Hebrew letters: it also passes niqqud and cantillation
 * marks (invisible combining characters), gershayim ״, geresh ׳ and the Hebrew
 * maqaf ־. Those reached the saved file name, and any system along the way that
 * mishandled them — mail clients especially — rendered each one as replacement
 * characters, so a report came out as "��סקר-בטיחות…" and could fail to save.
 *
 * So keep only what is unambiguous: Hebrew letters, Latin letters, digits,
 * space, hyphen and underscore. Hebrew punctuation that carries meaning is
 * transliterated rather than dropped, so "רמג״ה" stays readable as "רמגה"
 * instead of losing a character silently.
 */
export function sanitizeFileNamePart(input: string): string {
  return input
    // Decompose so any combining marks become separate code points…
    .normalize("NFD")
    // …then drop them. This also removes niqqud and cantillation.
    .replace(/[̀-֑ͯ-ׇֽֿׁׂׅׄ]/g, "")
    // Hebrew and typographic punctuation that reads as a separator or quote.
    .replace(/[־‐-―]/g, "-")   // maqaf ־ and en/em dashes
    // Geresh, gershayim, curly quotes and their ASCII equivalents. Removed
    // rather than replaced: in Hebrew they mark abbreviations, so בי"ס should
    // become ביס, not "בי ס".
    .replace(/[׳״‘-‟'"]/g, "")
    // Bidi and zero-width controls: invisible, and they corrupt file names.
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
    // Whatever is left must be a Hebrew letter, Latin letter, digit or separator.
    .replace(/[^א-תa-zA-Z0-9 _-]/g, " ")
    // Tidy the separators the substitutions above may have doubled up.
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "-")
    .replace(/^[\s-]+|[\s-]+$/g, "");
}


/** `reportNo` opens the name (SH-2026-00001 - …); without one the name is as it always was. */
export function buildPdfFileName(report: SurveyReport, reportNo?: string | null): string {
  // Form 8 keeps the business name in its own field, so reading placeName
  // alone left that name out of the file name entirely.
  const nameSource = report.surveyType === "accessibility_form_8" || report.surveyType === "accessibility_form_8b"
    ? report.form8BusinessName || report.placeName
    : report.surveyType === "accessibility_form_8_event"
    ? report.form8EventName || report.placeName
    // A welfare report is filed by the address inspected — the framework's
    // name is often the same from one branch to the next.
    : report.surveyType === "welfare_inspection"
    ? report.address?.trim() || report.placeName
    : report.placeName;
  // A missing name used to fall back to the Latin word "report", which put a
  // left-to-right run in the middle of an otherwise Hebrew name. WhatsApp then
  // wrapped the name in bidi control characters it draws as "�". Leave the
  // segment out instead — the prefix and date already identify the file.
  const date = report.surveyDate || new Date().toISOString().slice(0, 10);
  const config = getSurveyType(report.surveyType);
  const isApproval = report.reportMode === "approval";

  const safe = sanitizeFileNamePart(nameSource || "");
  const prefix = isApproval ? config.filePrefix.replace(/^(סקר|דוח)/, "אישור") : config.filePrefix;
  // The prefix is ours, but sanitize it too so a future label cannot
  // reintroduce the problem.
  const parts = [sanitizeFileNamePart(prefix), safe, date].filter(Boolean);
  return `${reportNo ? [reportNo, ...parts].join(" - ") : parts.join("-")}.pdf`;
}

export function statusLabel(s: string): string {
  switch (s) {
    case "compliant":      return "תקין";
    case "non_compliant":  return "לא תקין";
    case "not_applicable": return "לא רלוונטי";
    default:               return "ממתין לבדיקה";
  }
}

export { formatCurrency, formatHebrewDate };
