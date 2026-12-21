// The report's number, SH-2026-00001: reading it as people write it.
//
// The number itself is given by the database when a report's first final PDF
// is produced (supabase/report-numbers), is never part of the report's own
// data, and is never worked out here. This file only recognises one that was
// typed into a search box, by the same rules as numbering.parse there.

export interface NumberQuery {
  /** Undefined: any year. */
  year?: number;
  seq: number;
}

/** What copying from a Hebrew document brings along, and every kind of dash. */
const DIRECTION_MARKS = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const SEPARATORS = /[\s\-_/.\u05be\u2010-\u2015\u2212]+/g;

/** SH-2026-00042, sh2026 42, 2026-42, 00042, 42 - or null: not a number. */
export function parseReportNumber(text: string): NumberQuery | null {
  const s = text.toUpperCase().replace(DIRECTION_MARKS, "").replace(SEPARATORS, "-").replace(/^-+|-+$/g, "");
  const compact = s.replace(/-/g, "");
  const dated = /^(?:SH-?)?(20\d\d)-(\d{1,9})$/.exec(s)
    ?? /^(?:SH-?)?(20\d\d)(\d{5,9})$/.exec(s)
    ?? /^SH(20\d\d)(\d{5,9})$/.exec(compact);
  if (dated) return Number(dated[2]) > 0 ? { year: Number(dated[1]), seq: Number(dated[2]) } : null;
  const plain = /^(?:SH)?(\d{1,9})$/.exec(compact);
  return plain && Number(plain[1]) > 0 ? { seq: Number(plain[1]) } : null;
}

/** Whether this report's number is the one asked for. */
export function isNumber(reportNo: string | null | undefined, q: NumberQuery | null): boolean {
  if (!reportNo || !q) return false;
  const m = /^[A-Z]+-(\d{4})-(\d+)$/.exec(reportNo);
  return !!m && Number(m[2]) === q.seq && (q.year === undefined || q.year === Number(m[1]));
}
