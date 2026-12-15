// ── Element stability inspection — deterministic constants ──────────────────
// דוח בדיקת יציבות אלמנטים. All copy lives here as plain text so it can be
// reviewed/corrected easily (no OCR dependency at render time) and so the PDF
// keeps the text selectable/searchable rather than baking it into an image.

// Default fixed terms shown under the result ("המתקנים נמצאו יציבים").
// Extracted from the reference form. Each report may override these
// (SurveyReport.stabilityTerms); the "{validUntil}" token in the last clause
// is replaced at render time with report.elementValidUntil.
//
// NOTE (OCR review): clause 3 in the reference reads "...לפי תקנים רלוונטיים...".
// The scanned image showed a spurious "שש" between "תקנים" and "רלוונטיים"
// that appears to be a watermark artifact and was dropped. Verify against a
// clean copy of the source document and adjust here if needed.
export const ELEMENT_STABILITY_DEFAULT_TERMS: string[] = [
  'האלמנטים אשר הוצבו ע"י המזמין נמצאו מורכבים באופן יציב ובצורה תקינה.',
  'אישור זה מתייחס רק אל האלמנטים המפורטים בו, אשר הוצבו ע"י המזמין.',
  'הנני מאשר שהעבודות בוצעו בהתאם להנחיות ולדרישות החוזק, לפי תקנים רלוונטיים בהתאם לשביעות רצוני ואין לי הערות לגבי הביצוע.',
  "תוקף האישור הינו ליום הבדיקה בלבד.",
  "האישור אינו מתייחס לתשתיות המקום.",
  "אין לעשות כל שינוי באלמנטים אלא בידיעת המזמין ובאישורו. כל שינוי באלמנטים מצריך בדיקת יציבות חדשה.",
  'דו"ח זה הינו דו"ח הנדסי ולא דו"ח משפטי ואינו מהווה עדות לבית המשפט.',
  "תוקף הבדיקה הינו לשנה ועד לתאריך ה {validUntil}",
];

export const ELEMENT_STABILITY_RESULT_STABLE = "המתקנים נמצאו יציבים";
export const ELEMENT_STABILITY_RESULT_UNSTABLE = "המתקנים נמצאו לא יציבים";

// Clauses relevant ONLY when the result is "stable" (0-based indices matching
// the default list) — displayed clauses 1, 3, 4, 8. When the result is
// "unstable" these are omitted; the rest of the list still appears.
export const ELEMENT_STABILITY_STABLE_ONLY_INDICES = [0, 2, 3, 7];

// Footer shown at the bottom of every page — always the company's own
// identity, regardless of which consultant's account generated the report
// (unlike other survey types, this one is not personalized per-account).
export const ELEMENT_STABILITY_FOOTER = {
  company: 'שמר בטיחות יועצים בע"מ',
  phone: "052-2321144",
  email: "Info@shemerl.co.il",
  website: "www.shemersafety.co.il",
};

// Returns the effective term list for a report, with {validUntil} substituted.
export function resolveStabilityTerms(
  terms: string[] | undefined,
  validUntil?: string,
): string[] {
  const source = terms && terms.length > 0 ? terms : ELEMENT_STABILITY_DEFAULT_TERMS;
  return source.map((t) => t.replace("{validUntil}", validUntil || "__________"));
}

// ── Validity period (owner, 13.12.2026) ─────────────────────────────────────
// A construction approval is given for a day, for an event (until a date the
// inspector picks) or for a year. The editor used to ask for a date in every
// case, and the list of terms said both "for the day of the inspection only"
// (clause 4) and "for a year, until <date>" (clause 8) whatever was meant.
//
// The inspector now ticks "24 שעות" or "שנה מעת הבדיקה", or types a date, and
// the two clauses follow:
//
//   mode   | clause 4 (the validity statement)        | clause 8 (the year)
//   -------+------------------------------------------+--------------------
//   24h    | ל-24 שעות מעת הבדיקה                      | removed
//   year   | לשנה מעת הבדיקה                           | לשנה ועד לתאריך ה X
//   date   | עד לתאריך ה X                             | removed
//
// A report with no mode is one written before this existed. It prints exactly
// as it always did, so nothing already issued changes under anyone's feet.
export type ElementValidityMode = "24h" | "year" | "date";

const pad = (n: number) => String(n).padStart(2, "0");

// "YYYY-MM-DD[...]" moved by whole days or years, as a plain date. Done on the
// calendar fields rather than through Date so a timezone can never shift it.
function shiftDate(iso: string | undefined, days: number, years: number): string | undefined {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return undefined;
  const d = new Date(Date.UTC(Number(m[1]) + years, Number(m[2]) - 1, Number(m[3]) + days));
  if (isNaN(d.getTime())) return undefined;
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" as it is printed: 13.12.2026 בשעה 18:00.
export function formatValidityDate(v?: string): string | undefined {
  if (!v) return undefined;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/);
  if (!m) return v;
  const datePart = `${m[3]}.${m[2]}.${m[1]}`;
  return m[4] ? `${datePart} בשעה ${m[4]}` : datePart;
}

export interface ElementValidity {
  mode?: ElementValidityMode;
  /** The date the validity runs to, as stored ("YYYY-MM-DD[THH:mm]"). */
  until?: string;
  /** `until`, formatted for print. */
  untilText?: string;
  /** What the cover line "תוקף הבדיקה" prints. */
  coverText?: string;
}

export function resolveElementValidity(report: {
  elementValidityMode?: ElementValidityMode;
  elementValidUntil?: string;
  surveyDate?: string;
}): ElementValidity {
  const mode = report.elementValidityMode;
  if (mode === "24h") {
    const until = shiftDate(report.surveyDate, 1, 0);
    return { mode, until, untilText: formatValidityDate(until), coverText: "24 שעות מעת הבדיקה" };
  }
  if (mode === "year") {
    const until = shiftDate(report.surveyDate, 0, 1);
    const untilText = formatValidityDate(until);
    return { mode, until, untilText, coverText: untilText ? `שנה מעת הבדיקה, עד לתאריך ${untilText}` : "שנה מעת הבדיקה" };
  }
  const untilText = formatValidityDate(report.elementValidUntil);
  return { mode, until: report.elementValidUntil, untilText, coverText: untilText };
}

export interface ResolvedStabilityTerm {
  /** Position in the stored list — what the editor numbers and edits. */
  index: number;
  /** The clause as stored, before anything is filled in. */
  source: string;
  /** The clause as printed. */
  text: string;
  /** Left out of the printed report. */
  hidden: boolean;
  /** Why: the result is "unstable", or the validity period makes it moot. */
  hiddenReason?: "unstable" | "validity";
  /** Rewritten by the validity period (the editor shows what will print). */
  auto: boolean;
}

// The validity statement is recognised by its standard wording, so a list
// whose owner rewrote that clause keeps the owner's words.
const isDayOnlyClause = (t: string) => /^תוקף האישור הינו ליום הבדיקה בלבד\.?$/.test(t.trim());

export function resolveStabilityTermList(
  terms: string[] | undefined,
  validity: ElementValidity,
  status?: "stable" | "unstable",
): ResolvedStabilityTerm[] {
  const source = terms && terms.length > 0 ? terms : ELEMENT_STABILITY_DEFAULT_TERMS;
  const until = validity.untilText || "__________";
  return source.map((raw, index) => {
    let text = raw.replace("{validUntil}", until);
    let hidden = false;
    let hiddenReason: ResolvedStabilityTerm["hiddenReason"];
    let auto = false;
    if (validity.mode) {
      if (isDayOnlyClause(raw)) {
        auto = true;
        text = validity.mode === "24h" ? "תוקף האישור הינו ל-24 שעות מעת הבדיקה."
          : validity.mode === "year" ? "תוקף האישור הינו לשנה מעת הבדיקה."
          : `תוקף האישור הינו עד לתאריך ה ${until}.`;
      } else if (raw.includes("{validUntil}") && validity.mode !== "year") {
        auto = true;
        hidden = true;
        hiddenReason = "validity";
      }
    }
    if (status === "unstable" && ELEMENT_STABILITY_STABLE_ONLY_INDICES.includes(index)) {
      hidden = true;
      hiddenReason = "unstable";
    }
    return { index, source: raw, text, hidden, hiddenReason, auto };
  });
}

// ── Opening sentence (owner, 13.12.2026) ────────────────────────────────────
// "בתאריך ה-<date>, ערכתי סיור ב<place>, בוצעה בדיקת קונסטרוקציה ב<what>".
// The date and the place come from the report; the inspector types only what
// was inspected. Typing over the whole sentence (elementIntroText) replaces
// it. Until what was inspected is typed, the sentence ends at "בדיקת
// קונסטרוקציה." — and it prints all the same: the editor shows it as the
// opening of the report, and an approval came out without the opening it
// showed (owner, 15.12.2026).
export function composeElementIntro(report: {
  surveyDate?: string;
  placeName?: string;
  address?: string;
  elementIntroDetail?: string;
}): string {
  const date = formatValidityDate(report.surveyDate) || "__________";
  const place = [report.placeName, report.address].map((s) => s?.trim()).filter(Boolean);
  const where = place.length === 2 && place[0] === place[1] ? place[0] : place.join(", ");
  const detail = report.elementIntroDetail?.trim() || "";
  return `בתאריך ה-${date}, ערכתי סיור ב${where || "__________"}, בוצעה בדיקת קונסטרוקציה${detail ? ` ב${detail}` : "."}`;
}

export function resolveElementIntro(report: {
  elementIntroText?: string;
  elementIntroDetail?: string;
  surveyDate?: string;
  placeName?: string;
  address?: string;
}): string {
  if (report.elementIntroText?.trim()) return report.elementIntroText;
  return composeElementIntro(report);
}
