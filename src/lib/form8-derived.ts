import type { SurveyReport } from "./types";

// Rows 6 and 7 of Form 8's חלק ד' are the only two that follow from another
// row rather than from professional judgment: the source form fixes both at
// one per special viewing position — "מושבים מותאמים-אחד ליד כל מקום צפיה"
// and "חניות נגישות-כסכום מקומות הצפייה". So once the consultant has read the
// table in row 4 and settled on a number, these two are that same number.
//
// Rows 3, 4 and 5 are filled from the audience figure further down, and stay
// editable: the last word on a quantity is the מורשה's.

export const FORM8_DERIVED_ROW_IDS = [6, 7] as const;

/**
 * The viewing-position count the consultant wrote in row 4, or null when the
 * row holds no number yet.
 *
 * Row 4 is free text by design — the consultant reads the standard's table and
 * writes the requirement in their own words — so the count is read back from
 * what they wrote rather than from a second field beside it. A field of its own
 * only invited the audience figure to be typed there instead.
 *
 * The first number in the row is the count: the row is written as an answer
 * ("6", "נדרשות 6 עמדות צפייה מיוחדות"), so anything that follows — a clause
 * number, the capacity it was derived from — comes after it.
 */
export function viewingPositionsFromText(text: string): number | null {
  const match = text.match(/\d+/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The text row `id` should hold for `positions` special viewing positions,
 * or null when the row isn't one of the derived two.
 */
export function derivedRowText(id: number, positions: number): string | null {
  if (!Number.isFinite(positions) || positions <= 0) return null;
  switch (id) {
    case 6: return `${positions} מושבים מותאמים — אחד ליד כל מקום צפייה מיוחד.`;
    case 7: return `${positions} חניות נגישות — כמספר מקומות הצפייה המיוחדים.`;
    default: return null;
  }
}

// ── Rows that follow from the audience figure ───────────────────────────────
//
// The owner asked (13.12.2026) for the calculation to come back: the editor
// types the number of participants once, and rows 3, 4, 5, 6 and 7 are filled
// from the form's own tables. Every row stays an ordinary text box, so the
// מורשה can overrule any figure by hand.
//
// The tables are read exactly as they are printed on the form:
//   row 3 — receivers: up to 1,000 — 5%; up to 10,000 — 3% of the whole
//           audience + 50; above 10,000 — 1% of the whole audience + 320. The
//           percentage is of everyone, not of those above the step: the owner
//           confirmed that reading (13.12.2026; 2,000 people → 110).
//   row 4 — special viewing positions: the table image in form8-data.
//   row 5 — accessible toilets, by the count of row 4 (table 8.147).
// A fraction always rounds up — a part of a position is a position.


export const FORM8_AUTO_ROW_IDS = [3, 4, 5, 6, 7] as const;

type Row = { id: number; response: string };

const ceilDiv = (n: number, d: number) => Math.ceil(n / d);

/** "2,000" / "2000 איש" / "כ-2.000" → 2000; null when there is no figure. */
export function attendanceFromText(text: string | undefined): number | null {
  const match = (text ?? "").match(/\d[\d,.\s]*\d|\d/);
  if (!match) return null;
  // A dot or comma between digit groups is a thousands separator here: an
  // audience is a whole number of people.
  const n = Number(match[0].replace(/[,.\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Row 3 — personal receivers for the hearing-assistance system. */
export function hearingReceivers(attendance: number): number {
  if (attendance <= 1000) return ceilDiv(attendance * 5, 100);
  if (attendance <= 10000) return 50 + ceilDiv(attendance * 3, 100);
  return 320 + ceilDiv(attendance, 100);
}

/** Row 4 — special viewing positions, by the table printed in the form. */
export function viewingPositions(attendance: number): number {
  if (attendance <= 600) return Math.max(4, ceilDiv(attendance, 150));
  if (attendance <= 1000) return 6 + ceilDiv(attendance, 100);
  if (attendance <= 3000) return 4 + ceilDiv(attendance, 100);
  if (attendance <= 10000) return 28 + ceilDiv(attendance, 200);
  return 63 + ceilDiv(attendance, 400);
}

/** Row 5 — accessible toilets for `positions` special places (table 8.147). */
export function accessibleToiletsText(positions: number): string {
  const basis = `(לפי ${positions} מקומות ישיבה מיוחדים)`;
  if (positions <= 12) return `לפי האמור בפרט 8.146 ${basis}.`;
  if (positions <= 24) return `3 בתי שימוש נגישים, שמתוכם 1 משותף לשני המינים ${basis}.`;
  if (positions <= 40) return `4 בתי שימוש נגישים, שמתוכם 1 משותף לשני המינים ${basis}.`;
  if (positions <= 60) return `5 בתי שימוש נגישים, שמתוכם 2 משותפים לשני המינים ${basis}.`;
  return `${5 + Math.floor((positions - 61) / 20)} בתי שימוש נגישים ${basis}.`;
}

export const FORM8_NO_SEATS_TEXT = "לא נדרש — האירוע ללא מושבים.";

/** Rows 5–7 for a viewing-position count, whoever set it. */
function rowsFromPositions(positions: number, hasSeats: boolean): Record<number, string> {
  return {
    5: accessibleToiletsText(positions),
    6: hasSeats ? derivedRowText(6, positions)! : FORM8_NO_SEATS_TEXT,
    7: derivedRowText(7, positions)!,
  };
}

/**
 * What rows 3–7 say for this audience, or an empty record when there is no
 * figure to work from. `hasSeats` false leaves the adapted seats (row 6) out.
 */
export function form8AutoRows(attendance: number | null, hasSeats: boolean): Record<number, string> {
  if (attendance === null || !Number.isFinite(attendance) || attendance <= 0) return {};
  const n = attendance.toLocaleString("en-US");
  const positions = viewingPositions(attendance);
  return {
    3: `${hearingReceivers(attendance)} מקלטים אישיים למערכת עזר לשמיעה (לפי ${n} משתתפים).`,
    4: `נדרשות ${positions} עמדות צפייה מיוחדות (לפי ${n} ${hasSeats ? "מקומות ישיבה" : "משתתפים"}).`,
    ...rowsFromPositions(positions, hasSeats),
  };
}

export function requirementsOf(r: SurveyReport): Row[] {
  return r.form8Requirements?.length
    ? r.form8Requirements
    : Array.from({ length: 14 }, (_, i) => ({ id: i + 1, response: "" }));
}

/** Unset means the event has seats — what every earlier report assumed. */
export const form8HasSeats = (r: SurveyReport) => r.form8HasSeats !== false;

/**
 * Moves the calculated rows from one audience/seats state to another.
 *
 * A row is rewritten only while it is empty or still holds what the
 * calculation itself wrote last time. Anything the מורשה typed over it is
 * theirs and is left alone.
 */
function recalc(rows: Row[], before: Record<number, string>, after: Record<number, string>): Row[] {
  return rows.map((row) => {
    const was = before[row.id];
    const next = after[row.id];
    if (was === undefined && next === undefined) return row;
    const current = row.response.trim();
    // The figure was erased: what it had written goes with it.
    if (next === undefined) return current === was ? { ...row, response: "" } : row;
    return current === "" || current === was ? { ...row, response: next } : row;
  });
}

/** The audience figure was typed: store it and refill the rows that follow. */
export function withForm8Attendance(r: SurveyReport, attendance: string): SurveyReport {
  const hasSeats = form8HasSeats(r);
  const before = form8AutoRows(attendanceFromText(r.form8Attendance), hasSeats);
  const after = form8AutoRows(attendanceFromText(attendance), hasSeats);
  return { ...r, form8Attendance: attendance, form8Requirements: recalc(requirementsOf(r), before, after) };
}

/** "האירוע כולל מושבים" was switched. */
export function withForm8HasSeats(r: SurveyReport, hasSeats: boolean): SurveyReport {
  const attendance = attendanceFromText(r.form8Attendance);
  const rows = requirementsOf(r);
  const before = form8AutoRows(attendance, form8HasSeats(r));
  const after = form8AutoRows(attendance, hasSeats);
  // With no audience figure the rows were written from row 4 by hand; only
  // the seats row answers to the switch then.
  const positions = viewingPositionsFromText(rows.find((x) => x.id === 4)?.response ?? "");
  if (attendance === null && positions !== null) {
    const from = rowsFromPositions(positions, form8HasSeats(r));
    const to = rowsFromPositions(positions, hasSeats);
    return { ...r, form8HasSeats: hasSeats, form8Requirements: recalc(rows, { 6: from[6] }, { 6: to[6] }) };
  }
  return { ...r, form8HasSeats: hasSeats, form8Requirements: recalc(rows, before, after) };
}

/**
 * One row was typed. A new count in row 4 rewrites the rows that are counted
 * from it — 5, 6 and 7 — as it always rewrote 6 and 7.
 */
export function withForm8Requirement(r: SurveyReport, id: number, response: string): SurveyReport {
  const requirements = requirementsOf(r);
  const rows = requirements.map((x) => (x.id === id ? { ...x, response } : x));
  if (id !== 4) return { ...r, form8Requirements: rows };
  const prev = viewingPositionsFromText(requirements.find((x) => x.id === 4)?.response ?? "");
  const next = viewingPositionsFromText(response);
  if (next === null || next === prev) return { ...r, form8Requirements: rows };
  const derived = rowsFromPositions(next, form8HasSeats(r));
  return {
    ...r,
    form8Requirements: rows.map((x) => (derived[x.id] === undefined ? x : { ...x, response: derived[x.id] })),
  };
}
