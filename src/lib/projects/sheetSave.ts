/**
 * Writing the form from outside its own screens (the chat). The same cleaning and the same two calls the
 * form's autosave makes, guarded by the row version: a project that moved meanwhile refuses the write.
 */
import { setDetails, updateDetails, type EventDetails, type Project, type ProjectDetails } from "@/lib/projects/api";
import { cleanBusiness, isBusiness } from "./businessForm";
import { cleanV2, isV2 } from "./eventForm";
import type { Sheet } from "./intake";
import { cleanStorage, isStorage } from "./storageForm";

export const sheetOf = (p: Project): Sheet => ({
  base: { title: p.title, site_address: p.site_address, event_date: p.event_date, expected_attendance: p.expected_attendance, notes: p.notes },
  event: { ...(p.details ?? {}) },
});

/** The chat writes into the three current forms. An event project from before them is read, never rewritten. */
export const chatCanWrite = (p: Project): boolean => isStorage(p) || isBusiness(p) || isV2(p.details);

const stable = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
  : x));

function cleanBase(b: ProjectDetails, fallbackTitle: string): ProjectDetails {
  const t = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);
  // A project always has a name: an empty one keeps the name it had.
  return { ...b, title: b.title.trim() || fallbackTitle, site_address: t(b.site_address), notes: t(b.notes) };
}

/** Saves what differs from the project as it stands. Returns the project after the write (itself, when nothing differs). */
export async function saveSheet(from: Project, sheet: Sheet): Promise<Project> {
  const base = cleanBase(sheet.base, from.title);
  const clean = isStorage(from) ? cleanStorage : isBusiness(from) ? cleanBusiness : cleanV2;
  const event: EventDetails = { ...clean(sheet.event), instructions_text: from.details?.instructions_text };
  if (!event.instructions_text) delete event.instructions_text;
  let after = from;
  if (stable(cleanBase(sheetOf(from).base, from.title)) !== stable(base)) after = await updateDetails(after, base);
  if (stable(from.details ?? {}) !== stable(event)) after = await setDetails(after, event);
  return after;
}
