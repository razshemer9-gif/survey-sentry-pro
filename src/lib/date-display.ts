const HEBREW_MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];

/**
 * How a date reads on screen: day, month, year — 30/11/2026.
 *
 * The browser's own date box draws its value in the phone's language, not
 * the page's, so on an English-language iPhone a Hebrew form showed
 * "Nov 2026 30" — the month spelled out in English and the parts reordered
 * by the right-to-left line. The value the box holds is always ISO
 * (2026-11-30, or 2026-11-30T18:00 with a time), so it is read here and
 * written the way every Israeli form writes it.
 *
 * Only the display changes. What is stored, and what the PDF prints, is the
 * same ISO string as before.
 */
export function formatDateIL(value: string | undefined | null): string {
  if (!value) return "";
  // A month on its own (2026-12) reads as words, the way the screens that
  // pick one already write it: "דצמבר 2026".
  const month = /^(\d{4})-(\d{2})$/.exec(value);
  if (month) {
    const name = HEBREW_MONTHS[Number(month[2]) - 1];
    return name ? `${name} ${month[1]}` : value;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!m) return value;
  const [, y, mo, d, h, mi] = m;
  const date = `${d}/${mo}/${y}`;
  return h !== undefined ? `${date} ${h}:${mi}` : date;
}
