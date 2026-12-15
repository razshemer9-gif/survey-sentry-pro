/**
 * Words for the projects module.
 *
 * Two audiences. The worker sees only the labels the database gives him
 * (`worker_label`): never "build", "station", a version or anything about
 * how the plan is made. The owner sees the full status and the actions the
 * status machine allows him (contract §8.1). These lists only decide which
 * buttons to show; the database checks every move again.
 */
import type { FileRole, ProjectStatus } from "./api";

export const OWNER_STATUS: Record<ProjectStatus, string> = {
  draft: "טיוטה אצל העובד",
  submitted: "ממתין לאישור התחלה",
  ready_for_work: "מאושר, ממתין למחשב המשרד",
  in_work: "בעבודה במשרד",
  waiting_answers: "ממתין לתשובות",
  in_review: "גרסה ממתינה לבדיקתך",
  corrections: "בתיקון",
  final_requested: "הופקה בקשה לקבצים סופיים",
  awaiting_signoff: "קבצים סופיים ממתינים לאישורך",
  approved: "אושר",
  delivered: "נמסר",
  closed: "סגור",
  on_hold: "מושהה",
  cancelled: "בוטל",
};

/** Statuses that need the owner to act. */
export const OWNER_ATTENTION: ProjectStatus[] = ["submitted", "waiting_answers", "in_review", "awaiting_signoff"];

export type OwnerFilter = "attention" | "active" | "done" | "all";

export function matchesFilter(s: ProjectStatus, f: OwnerFilter): boolean {
  if (f === "all") return true;
  if (f === "attention") return OWNER_ATTENTION.includes(s);
  if (f === "done") return ["approved", "delivered", "closed", "cancelled"].includes(s);
  return !["approved", "delivered", "closed", "cancelled"].includes(s);
}

export interface OwnerAction {
  to: ProjectStatus;
  label: string;
  tone: "primary" | "neutral" | "danger";
  /** Ask for a short note before moving (kept in the project log). */
  askNote?: boolean;
  confirm?: string;
}

/** Moves that make the plan final: refused while a blocking question is open (5a; the database refuses too). */
export const FINAL_MOVES: ProjectStatus[] = ["final_requested", "approved"];

/** The owner's next moves from each status (the "approve" moves are his alone). */
export function ownerActions(s: ProjectStatus, beforeHold: string | null): OwnerAction[] {
  const hold: OwnerAction = { to: "on_hold", label: "השהיה", tone: "neutral" };
  const cancel: OwnerAction = { to: "cancelled", label: "ביטול הפרויקט", tone: "danger", confirm: "לבטל את הפרויקט? אי אפשר להחזיר." };
  switch (s) {
    // A project the owner opened himself is sent from here (the same gate applies).
    case "draft": return [{ to: "submitted", label: "שליחה לבדיקה", tone: "primary" }, cancel];
    case "submitted": return [
      { to: "ready_for_work", label: "אישור התחלת עבודה", tone: "primary" },
      { to: "draft", label: "החזרה לעובד להשלמה", tone: "neutral", askNote: true },
      hold, cancel];
    case "ready_for_work": return [hold, cancel];
    case "in_work": return [hold, cancel];
    case "waiting_answers": return [
      { to: "ready_for_work", label: "המשך עבודה עם התשובות", tone: "primary", askNote: true }, hold, cancel];
    case "in_review": return [
      { to: "final_requested", label: "הגרסה תקינה: להפיק קבצים סופיים", tone: "primary" },
      // 5a: a draft went out with its questions; the owner answered (or the worker did) and the work goes on.
      { to: "ready_for_work", label: "המשך עם התשובות", tone: "neutral", askNote: true },
      { to: "corrections", label: "שליחה לתיקון", tone: "neutral", askNote: true },
      hold, cancel];
    case "corrections": return [hold, cancel];
    // The plan still needs a change after "final" was pressed: back to corrections, a new version for review (owner, 15.12.2026).
    case "final_requested": return [
      { to: "corrections", label: "החזרה לתיקון", tone: "neutral", askNote: true }, hold, cancel];
    case "awaiting_signoff": return [
      // The confirmation lists the exact files of the version (OwnerPanel); the approval is locked to them.
      { to: "approved", label: "אישור הגרסה הסופית", tone: "primary" },
      { to: "corrections", label: "שליחה לתיקון", tone: "neutral", askNote: true },
      hold, cancel];
    case "approved": return [
      { to: "delivered", label: "סימון: נמסר ללקוח", tone: "primary" },
      // Any change after the approval: reopen, a new version, a new approval (the old one stays in the history).
      { to: "corrections", label: "פתיחה מחדש לתיקון", tone: "neutral", askNote: true },
      hold];
    case "delivered": return [
      { to: "closed", label: "סגירת הפרויקט", tone: "primary" },
      { to: "corrections", label: "פתיחה מחדש לתיקון", tone: "neutral", askNote: true }];
    case "closed": return [{ to: "corrections", label: "פתיחה מחדש לתיקון", tone: "neutral", askNote: true }];
    case "on_hold": return beforeHold
      ? [{ to: beforeHold as ProjectStatus, label: "חידוש מההשהיה", tone: "primary" }, cancel]
      : [cancel];
    case "cancelled": return [];
  }
}

/**
 * The three kinds of information a worker gives, kept apart all the way to
 * the office PC (the REQUEST file lists them apart too):
 * - base: what the AutoCAD drawing is drawn ON (the underlay): a PDF, DWG or
 *   image of the plan, or an aerial photo;
 * - instructions: what to draw: markup made in the app, a photo of a printed
 *   page marked in pen, a sketch, a photo from the gallery;
 * - details: the required facts and free text (not files).
 */
export type FileCategory = "base" | "instructions";

export const BASE_ROLES: { role: FileRole; label: string }[] = [
  { role: "base", label: "תוכנית (PDF / DWG / תמונה)" },
  { role: "aerial", label: "תצלום אווירי / רחפן" },
];

export const INSTRUCTION_ROLES: { role: FileRole; label: string }[] = [
  { role: "marking", label: "צילום דף מסומן / סקיצה" },
  { role: "site_photo", label: "תמונה מהגלריה" },
];

export function categoryOf(role: FileRole): FileCategory | "office" | "other" | "previous" | "answer" {
  if (role === "base" || role === "aerial") return "base";
  // A previous plan is a reference to verify, never this year's base: kept apart (stage 4e).
  if (role === "previous_plan") return "previous";
  if (role === "answer_attachment") return "answer";
  if (role === "marking" || role === "markup_png" || role === "site_photo" || role === "markup_json") return "instructions";
  if (role.startsWith("final_") || role === "review_pdf" || role === "binder_review_pdf") return "office";
  return "other";
}

export const ROLE_LABEL: Record<FileRole, string> = {
  base: "תוכנית",
  marking: "דף מסומן / סקיצה",
  site_photo: "תמונה מהגלריה",
  aerial: "צילום אוויר",
  reference: "מסמך נלווה",
  voice: "הקלטה",
  other: "אחר",
  markup_json: "נתוני סימון",
  markup_png: "סימון באפליקציה",
  correction_attachment: "קובץ לתיקון",
  review_pdf: "גרסה לבדיקה",
  final_pdf: "PDF סופי",
  final_dwg: "DWG סופי",
  final_dwf: "DWF סופי",
  final_zip: "ZIP סופי",
  answer_attachment: "קובץ לתשובה",
  previous_plan: "תוכנית קודמת",
  binder_review_pdf: "אוגדן לבדיקה",
  final_binder_pdf: "אוגדן PDF סופי",
  final_binder_docx: "אוגדן Word סופי",
  authority_doc: "דרישות מהרשויות",
  exhibit: "מיצג",
};

/** Whether a worker may add files now (the database says the same). */
export function workerCanAddFiles(s: ProjectStatus): boolean {
  return s === "draft" || s === "submitted" || s === "waiting_answers";
}

/** A Hebrew date for a list line. */
export function shortDate(iso: string | null): string {
  if (!iso) return "לא ידוע";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
  if (Number.isNaN(d.getTime())) return "לא ידוע";
  return d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Same rule as the database's `leaks_internal`, checked before sending. */
export function leaksInternal(text: string): boolean {
  return /(claude|\bai\b|anthropic|בינה|סקיל|skill|session|סשן|script|סקריפט|prompt|cad-sandbox|[a-z]:\\|\\\\)/i.test(text);
}
