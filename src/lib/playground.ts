// ── מתקן משחקים- ת"י 1498 ────────────────────────────────────────────────────
// The certified inspector's certificate for playground equipment (owner,
// 14.12.2026), after the certificate the office issues by hand: the order,
// the specification, what was tested against which parts of the standard,
// the summary and its notes, the description of the facilities with their
// photographs, and the defects with their classification.
//
// The wording is the certificate's and is fixed; a report fills in the
// blanks. All of it lives here as plain text, so that it can be read and
// corrected in one place and the PDF keeps it as selectable text.
import type { ConsultantSettings, SurveyReport } from "./types";

export const PLAY_STANDARD = 'ת"י 1498';
export const PLAY_EDITION = "2006";
export const PLAY_DEFAULT_KIND = "בדיקת תחזוקה שנתית";
export const PLAY_INSPECTOR_ROLE = "בודק מוסמך";

/** What a blank prints as: a line to fill in by hand. */
export const PLAY_BLANK = "__________";
const fill = (v: string | undefined) => v?.trim() || PLAY_BLANK;

/** The eight parts of the standard, as the certificate lists them. */
export const PLAY_PARTS: { part: number; title: string }[] = [
  { part: 1, title: "מתקני משחקים: דרישות בטיחות כלליות ושיטות בדיקה" },
  { part: 2, title: "מתקני משחקים: דרישות בטיחות נוספות ושיטות בדיקה נוספות לנדנדות תלויות" },
  { part: 3, title: "מתקני משחקים: דרישות בטיחות נוספות ושיטות בדיקה נוספות למגלשות" },
  { part: 4, title: "מתקני משחקים: דרישות בטיחות נוספות ושיטות בדיקה נוספות למסילות גלישה" },
  { part: 5, title: "מתקני משחקים: דרישות בטיחות נוספות ושיטות בדיקה נוספות לקרוסלות" },
  { part: 6, title: "מתקני משחקים: דרישות בטיחות נוספות ושיטות בדיקה נוספות לנדנדות מאזניים" },
  { part: 7, title: "מתקני משחקים: מדריך להתקנה, לפיקוח לתחזוקה ולתפעול" },
  { part: 8, title: "מתקני משחקים: אתר המשחקים" },
];
/** The parts a new certificate starts with: the general requirements, the
 *  maintenance guide and the site — the ones every inspection covers. */
export const PLAY_DEFAULT_PARTS = [1, 7, 8];

/** The parts this certificate tested against, in the standard's order. */
export function playParts(report: Pick<SurveyReport, "playParts">): number[] {
  const chosen = report.playParts ?? PLAY_DEFAULT_PARTS;
  return PLAY_PARTS.map((p) => p.part).filter((p) => chosen.includes(p));
}

/** The patch that marks or unmarks a part. */
export function playPartPatch(report: Pick<SurveyReport, "playParts">, part: number, on: boolean): Partial<SurveyReport> {
  const rest = playParts(report).filter((p) => p !== part);
  return { playParts: on ? [...rest, part].sort((a, b) => a - b) : rest };
}

export const PLAY_AGE_GROUPS = ["עד גיל 3", "מעל גיל 3", "עד גיל 8 בליווי מבוגר"] as const;
export const PLAY_SURFACES = ["חול", "חצץ", "דשא", "גומי מלאכותי", "ספוג"] as const;

export type PlaySeverity = "critical" | "severe" | "light";
export const PLAY_SEVERITIES: PlaySeverity[] = ["critical", "severe", "light"];
export const PLAY_SEVERITY_LABELS: Record<PlaySeverity, string> = {
  critical: "קריטי",
  severe: "חמור",
  light: "קל",
};

/** A list with or without one of its values, kept in the order of `all`. */
export function toggled<T extends string>(all: readonly T[], current: readonly string[] | undefined, value: T, on: boolean): T[] {
  return all.filter((v) => (v === value ? on : (current ?? []).includes(v)));
}

/** "03/02/2026" from "2026-02-03"; anything else as it is. */
export function playDate(iso: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso ?? "");
}

/** The certificate's number: the date of the inspection and its serial. */
export function playCertificateNumber(report: Pick<SurveyReport, "surveyDate" | "playCertificateSerial">): string {
  const serial = report.playCertificateSerial?.trim();
  return [playDate(report.surveyDate), serial].filter(Boolean).join("-");
}

export function playKind(report: Pick<SurveyReport, "playInspectionKind">): string {
  return report.playInspectionKind?.trim() || PLAY_DEFAULT_KIND;
}

// ── The facilities and the defects ──────────────────────────────────────────

export type PlayFacility = NonNullable<SurveyReport["playFacilities"]>[number];
export type PlayDefect = NonNullable<SurveyReport["playDefects"]>[number];

interface PrintedPhoto { src: string; note: string; large: boolean }
const printedPhotos = (e: { photos?: string[]; photoNotes?: string[]; photoLarge?: boolean[] }): PrintedPhoto[] =>
  (e.photos ?? []).map((src, i) => ({ src, note: e.photoNotes?.[i]?.trim() ?? "", large: !!e.photoLarge?.[i] }));

export interface PlayFacilityRow {
  /** "מתקן מס' N" — its place in the list as typed, so a defect's number
   *  goes on meaning the same facility when an empty row is left out. */
  number: number;
  text: string;
  details: string;
  photos: PrintedPhoto[];
}

/** The facilities as printed; a row with nothing in it is left out. */
export function playFacilityRows(report: Pick<SurveyReport, "playFacilities">): PlayFacilityRow[] {
  return (report.playFacilities ?? [])
    .map((e, i) => ({ number: i + 1, text: e.text.trim(), details: e.details?.trim() ?? "", photos: printedPhotos(e) }))
    .filter((e) => e.text || e.details || e.photos.length);
}

export interface PlayDefectRow {
  facility: string;
  text: string;
  clause: string;
  severity: PlaySeverity;
  photos: PrintedPhoto[];
}

/** The defects as printed; a row with no description and no photograph is left out. */
export function playDefectRows(report: Pick<SurveyReport, "playDefects">): PlayDefectRow[] {
  return (report.playDefects ?? [])
    .map((d) => ({
      facility: d.facility?.trim() ?? "",
      text: d.text.trim(),
      clause: d.clause?.trim() ?? "",
      severity: d.severity ?? "light",
      photos: printedPhotos(d),
    }))
    .filter((d) => d.text || d.photos.length);
}

// ── The summary and its notes ───────────────────────────────────────────────

export interface PlayText {
  summary: string[];
  notes: string[];
}

type TextFields = Pick<SurveyReport,
  "playCompliance" | "playDefects" | "playStopNoteOff" | "playAgeGroups" | "playSurfaces" | "playSurfaceSupplier">;

/**
 * Whether the facilities meet the standard. Said by the inspector; until it
 * is, a certificate with a critical or a severe defect reads "לא מתאימים" —
 * it cannot say the opposite of its own table by default.
 */
export function playCompliant(report: Pick<SurveyReport, "playCompliance" | "playDefects">): boolean {
  if (report.playCompliance) return report.playCompliance === "compliant";
  return !playDefectRows(report).some((d) => d.severity !== "light");
}

/**
 * The summary and the notes with this certificate's values in them.
 *
 * The first two notes of the certificate — the classes of the defects, where
 * they were found, and the owner's duty under clause 7.2 of part 7 to keep
 * the facility out of use until it is repaired — are about defects, so they
 * print only when the table has any, and are written from the table: the
 * note cannot name a class or a facility the table does not.
 */
export function playText(report: TextFields): PlayText {
  const defects = playDefectRows(report);
  const classes = PLAY_SEVERITIES.filter((s) => defects.some((d) => d.severity === s)).map((s) => PLAY_SEVERITY_LABELS[s]);
  const facilities = [...new Set(defects.map((d) => d.facility).filter(Boolean))];
  const ages = PLAY_AGE_GROUPS.filter((a) => (report.playAgeGroups ?? []).includes(a));
  const surfaces = PLAY_SURFACES.filter((s) => (report.playSurfaces ?? []).includes(s));
  const supplier = report.playSurfaceSupplier?.trim();

  const notes: string[] = [];
  if (defects.length > 0) {
    notes.push(`לאור הפגמים אשר סווגו ${classes.join(", ")} – התגלו במתקן מס' ${facilities.join(", ") || PLAY_BLANK}.`);
    if (!report.playStopNoteOff) notes.push("לפי דרישות סעיף 7.2 חלק 7 בתקן, על בעלי המתקן למנוע הפעלתו עד לתיקונו.");
  }
  notes.push(
    `מתקני המשחקים הנ"ל נבדקו בהתאם לדרישות התקן לילדים ${ages.join(" / ") || PLAY_BLANK}.`,
    `כיסוי השטח באתר בוצע באמצעות ${surfaces.join(" / ") || PLAY_BLANK}${supplier ? `, ספק: ${supplier}` : ""}.`,
    "על מתקני משחקים חלה חובת תו תקן, בעל המתקן נדרש לתחזק את המתקנים באמצעות גוף בעל היתר ממכון התקנים.",
  );

  return {
    summary: [
      `המתקנים הנ"ל ${playCompliant(report) ? "מתאימים" : "לא מתאימים"} לדרישות התקן ${PLAY_STANDARD} בסעיפים המופיעים במהות הבדיקה.`,
      "המתקנים מתאימים לשאר סעיפי התקן שלפיהם נבדקו.",
      "הפגמים מוגדרים בהמשך התעודה בטבלת סיווג הפגם כ: קריטי-חמור-קל.",
    ],
    notes,
  };
}

/** "מפרט הבדיקה", line by line. */
export function playSpecification(report: Pick<SurveyReport, "playManufacturer" | "placeName">): string[] {
  return [
    `מתקני משחקים לילדים מתוצרת ${fill(report.playManufacturer)}`,
    `המותקנים ${fill(report.placeName)}`,
    "תיאור מפורט של המתקנים בהמשך תעודת הבדיקה",
  ];
}

/** The inspector's own name this certificate carries, from their הגדרות. */
export function playIdentity(settings: ConsultantSettings): Partial<SurveyReport> {
  const name = settings.consultantName?.trim();
  return name ? { playInspectorName: name } : {};
}
