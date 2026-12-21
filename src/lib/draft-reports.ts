// New reports that nobody has touched yet.
//
// Opening a new report must not create one: no row in the database, no copy
// on the device, nothing in the activity log. So a new report lives here, in
// memory only, until the first real change - typing, choosing, adding a
// photo or a finding. At that moment the editor saves it like any report and
// lets go of it here. A report left untouched simply disappears.
import { SurveyReport } from "./types";

const drafts = new Map<string, SurveyReport>();

/** Keep a new, unsaved report for the editor to open. */
export function holdDraft(report: SurveyReport): void {
  drafts.set(report.id, report);
}

/** The unsaved new report with this id, if it is one. */
export function peekDraft(id: string): SurveyReport | undefined {
  return drafts.get(id);
}

/** Forget it: it was saved, or it was left untouched. */
export function releaseDraft(id: string): void {
  drafts.delete(id);
}

/**
 * Whether two copies of a report differ in anything but the moment they were
 * saved. Values that are the very same object are not compared again, so the
 * cost is that of the fields that actually changed (a report carries its
 * photographs inline and can be many megabytes).
 */
export function reportContentDiffers(a: SurveyReport, b: SurveyReport): boolean {
  if (a === b) return false;
  const ra = a as unknown as Record<string, unknown>;
  const rb = b as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  for (const k of keys) {
    if (k === "updatedAt" || k === "reportNo") continue;
    const x = ra[k];
    const y = rb[k];
    if (Object.is(x, y)) continue;
    const emptyX = x === undefined || x === null || x === "";
    const emptyY = y === undefined || y === null || y === "";
    if (emptyX && emptyY) continue;
    if (typeof x !== "object" || typeof y !== "object" || x === null || y === null) return true;
    if (JSON.stringify(x) !== JSON.stringify(y)) return true;
  }
  return false;
}
