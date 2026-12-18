import { v4 as uuid } from "uuid";
import { ChecklistItem } from "./types";

/**
 * The standing findings of a סקר בטיחות מוסדות חינוך (מוסח), as the owner
 * listed them (18.12.2026).
 *
 * A new education survey opens on this whole list with every finding
 * switched off, the way the accessibility survey does; the inspector ticks
 * the ones found on site and fills them in. Only those are printed — see
 * lib/finding-selection.
 *
 * Each row lands in the PDF's columns as they already are: `area` is
 * "תחום הבדיקה" (the finding's title), `clause` is "סעיף", and
 * `requirement` is "הדרישה" (the finding's notes).
 */
export interface EduFinding {
  clause: string;
  requirement: string;
  area: string;
}

export const EDU_FINDINGS: readonly EduFinding[] = [
  { clause: "2.4", requirement: "מעקות בטיחות", area: "מיקום המוסד" },
  { clause: "3.1", requirement: "החצר תהיה נקייה ממפגעים", area: "תשתיות" },
  { clause: "3.6", requirement: "גידור מפגעים בחצר", area: "תשתיות" },
  { clause: "3.18", requirement: "צמחייה", area: "ארגון החצר" },
  { clause: "3.19", requirement: "מעקות בהפרשי גובה", area: "מפלסים בחצר" },
  { clause: "3.27", requirement: "מרווחים בסורגים", area: "גדר" },
  { clause: "3.55", requirement: "שוליים במגרשים", area: "מגרשי ספורט" },
  { clause: "5.1", requirement: "עצמים בולטים בחצר", area: "מפגעים קבועים וניידים" },
  { clause: "5.5", requirement: "קיבוע ארונות", area: "מפגעים קבועים וניידים" },
  { clause: "5.13", requirement: "גובה חלונות מעל 1.5 מטר", area: "חלונות וסורגים" },
  { clause: "5.21", requirement: "מגיני אצבעות", area: "דלתות" },
  { clause: "5.29", requirement: "מעקות", area: "אלמנטים וחומרים במבנה" },
  { clause: "5.35", requirement: "מאחזי יד", area: "אלמנטים וחומרים במבנה" },
  { clause: "7.6", requirement: "המטבח יופרד", area: "המטבח" },
  { clause: "9.4", requirement: "שקעים 1.8 מטר", area: "מפסקים ושקעים" },
  { clause: "11.1", requirement: "שוליים באולם", area: "אולמות ספורט" },
];

/** The findings a new education survey opens with (still to be switched off by the caller). */
export function eduFindingItems(): ChecklistItem[] {
  return EDU_FINDINGS.map((f) => ({
    id: uuid(),
    title: f.area,
    clause: f.clause,
    notes: f.requirement,
    status: "non_compliant" as const,
    estimatedCost: 0,
  }));
}

/** How a finding is named in the list: "5.21 מגיני אצבעות - דלתות". */
export function eduFindingLabel(item: Pick<ChecklistItem, "title" | "clause" | "notes">): string {
  const head = [item.clause, item.notes?.trim()].filter(Boolean).join(" ");
  if (!head) return item.title;
  return item.title ? `${head} - ${item.title}` : head;
}
