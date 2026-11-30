// Spoken Hebrew, as a speech recogniser hands it back, turned into what a
// report field holds: a date, a number, one of a few choices, a yes or a no,
// or a command to the assistant itself ("דלג", "חזור", "סיום").
//
// Everything here is pure and works on plain strings, so the whole of the
// assistant's understanding can be tested without a microphone.

const NIQQUD = /[֑-ׇ]/g;

/** Lower-cased, without niqqud or punctuation, single-spaced. */
export function normalizeUtterance(text: string): string {
  return (text ?? "")
    .replace(NIQQUD, "")
    .toLowerCase()
    .replace(/[.,!?;:"'״׳`()[\]{}\-–—_/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): string[] {
  const n = normalizeUtterance(text);
  return n ? n.split(" ") : [];
}

// Words people put around a command without meaning anything by them.
const COURTESY = new Set(["בבקשה", "תודה", "יאללה", "נו", "אז", "אוקיי", "אוקי", "טוב"]);

function stripCourtesy(text: string): string {
  const t = tokens(text);
  while (t.length > 1 && COURTESY.has(t[0])) t.shift();
  while (t.length > 1 && COURTESY.has(t[t.length - 1])) t.pop();
  return t.join(" ");
}

export type VoiceCommand = "skip" | "back" | "stop" | "repeat" | "help";
export type ItemCommand = "delete" | "attach";

// Commands are matched against the WHOLE utterance, never a word inside a
// longer one: "די" ends the session, but "די רחב" is a measurement.
const COMMANDS: Record<VoiceCommand, string[]> = {
  skip: [
    "דלג", "דלגי", "תדלג", "תדלגי", "לדלג", "הבא", "הלאה", "המשך", "תמשיך", "תמשיכי",
    "אין", "אין לי", "לא יודע", "לא יודעת", "ריק", "להשאיר ריק", "תשאירי ריק", "פאס", "דלג על זה", "תדלגי על זה",
  ],
  back: [
    "חזור", "חזרי", "תחזור", "תחזרי", "חזרה", "אחורה", "חזור אחורה", "חזרי אחורה", "תחזרי אחורה",
    "הקודם", "השאלה הקודמת", "שאלה קודמת", "תקני", "לתקן", "טעות",
  ],
  stop: [
    "עצור", "עצרי", "תעצור", "תעצרי", "סיים", "סיימי", "תסיים", "תסיימי", "סיום", "סיימנו",
    "די", "מספיק", "יציאה", "צא", "צאי", "סגור", "סגרי", "ביי", "להתראות",
  ],
  repeat: [
    "שוב", "עוד פעם", "מה", "מה אמרת", "לא שמעתי", "לא הבנתי", "סליחה",
    "תחזרי על השאלה", "חזרי על השאלה", "חזור על השאלה", "תחזור על השאלה",
  ],
  help: ["עזרה", "מה אפשר להגיד", "פקודות", "מה אפשר לומר"],
};

const ITEM_COMMANDS: Record<ItemCommand, string[]> = {
  delete: [
    "מחק", "מחקי", "תמחק", "תמחקי", "למחוק", "מחק את זה", "תמחקי את זה",
    "בלי התמונה הזאת", "תמונה לא רלוונטית", "לא רלוונטי", "לא רלוונטית",
  ],
  attach: [
    "אותו ממצא", "אותו אלמנט", "אותו מפגע", "אותו דבר", "צרף לקודם", "צרפי לקודם",
    "תצרף לקודם", "תצרפי לקודם", "לקודם", "המשך של הקודם", "המשך הקודם", "גם לקודם", "שייך לקודם",
  ],
};

function matchTable<K extends string>(table: Record<K, string[]>, text: string): K | null {
  const said = stripCourtesy(text);
  if (!said) return null;
  for (const key of Object.keys(table) as K[]) {
    if (table[key].includes(said)) return key;
  }
  return null;
}

export function detectCommand(text: string): VoiceCommand | null {
  return matchTable(COMMANDS, text);
}

export function detectItemCommand(text: string): ItemCommand | null {
  return matchTable(ITEM_COMMANDS, text);
}

// ── Yes / no ────────────────────────────────────────────────────────────────

const YES = new Set([
  "כן", "נכון", "בטח", "בהחלט", "אכן", "חיובי", "אישור", "מאשר", "מאשרת", "בדיוק", "סבבה",
  "אוקיי", "אוקי", "יופי", "יש", "בסדר", "קדימה", "כמובן", "להשאיר", "תשאירי", "השאירי", "השאר", "תשאיר",
]);
const NO = new Set(["לא", "שלילי", "אין", "לשנות", "תשני", "שני", "תשנה", "שנה"]);

/** true for a yes, false for a no, null when it is neither. */
export function parseYesNo(text: string): boolean | null {
  const t = tokens(text);
  while (t.length > 1 && ["בבקשה", "יאללה", "נו", "אז", "אה", "אממ"].includes(t[0])) t.shift();
  if (t.length === 0) return null;
  if (t[0] === "ממש" && t[1] === "לא") return false;
  if (t[0] === "בכלל" && t[1] === "לא") return false;
  if (YES.has(t[0])) return true;
  if (NO.has(t[0])) return false;
  if (t.length === 1 && t[0] === "טוב") return true;
  return null;
}

// ── Choices ─────────────────────────────────────────────────────────────────

export interface ChoiceOption<V extends string = string> {
  value: V;
  /** What she says back once it is chosen. */
  label: string;
  /** Words or phrases that pick this option. Matched as whole words. */
  keywords: string[];
}

const ORDINALS: string[][] = [
  ["1", "אחת", "אחד", "ראשון", "ראשונה", "הראשון", "הראשונה"],
  ["2", "שתיים", "שתים", "שניים", "שנים", "שני", "שנייה", "השני", "השנייה"],
  ["3", "שלוש", "שלושה", "שלישי", "שלישית", "השלישי", "השלישית"],
  ["4", "ארבע", "ארבעה", "רביעי", "רביעית", "הרביעי", "הרביעית"],
  ["5", "חמש", "חמישה", "חמישי", "חמישית", "החמישי", "החמישית"],
  ["6", "שש", "שישה", "שישי", "שישית", "השישי", "השישית"],
];

function containsPhrase(words: string[], phrase: string): boolean {
  const p = tokens(phrase);
  if (p.length === 0) return false;
  for (let i = 0; i + p.length <= words.length; i++) {
    let ok = true;
    for (let j = 0; j < p.length; j++) {
      // A prefixed form ("ביציבים", "והאישור") still counts.
      const w = words[i + j];
      if (w !== p[j] && !(w.length === p[j].length + 1 && "בלהוכש".includes(w[0]) && w.slice(1) === p[j])) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/**
 * The option the answer names. The longest matching phrase wins, so "לא
 * יציבים" picks the unstable option even though it contains "יציבים". An
 * answer that is only an ordinal ("השני", "אפשרות 2") picks by position.
 */
export function parseChoice<V extends string>(text: string, options: ChoiceOption<V>[]): ChoiceOption<V> | null {
  const words = tokens(text);
  if (words.length === 0) return null;
  let best: { option: ChoiceOption<V>; score: number } | null = null;
  for (const option of options) {
    for (const k of option.keywords) {
      if (containsPhrase(words, k)) {
        const score = normalizeUtterance(k).length;
        if (!best || score > best.score) best = { option, score };
      }
    }
  }
  if (best) return best.option;

  const rest = words.filter((w) => w !== "אפשרות" && w !== "מספר" && w !== "את");
  if (rest.length === 1) {
    const idx = ORDINALS.findIndex((forms) => forms.includes(rest[0]));
    if (idx >= 0 && idx < options.length) return options[idx];
  }
  return null;
}

// ── Numbers ─────────────────────────────────────────────────────────────────

const UNITS: Record<string, number> = {
  "אפס": 0,
  "אחת": 1, "אחד": 1,
  "שתיים": 2, "שתים": 2, "שניים": 2, "שנים": 2, "שתי": 2, "שני": 2,
  "שלוש": 3, "שלושה": 3, "שלושת": 3,
  "ארבע": 4, "ארבעה": 4, "ארבעת": 4,
  "חמש": 5, "חמישה": 5, "חמשת": 5,
  "שש": 6, "שישה": 6, "ששת": 6,
  "שבע": 7, "שבעה": 7, "שבעת": 7,
  "שמונה": 8, "שמונת": 8,
  "תשע": 9, "תשעה": 9, "תשעת": 9,
};
const TENS: Record<string, number> = {
  "עשר": 10, "עשרה": 10, "עשרת": 10,
  "עשרים": 20, "שלושים": 30, "ארבעים": 40, "חמישים": 50,
  "שישים": 60, "שבעים": 70, "שמונים": 80, "תשעים": 90,
};
const HUNDREDS: Record<string, number> = { "מאה": 100, "מאתיים": 200 };
const THOUSANDS: Record<string, number> = { "אלף": 1000, "אלפיים": 2000 };

function numberWord(w: string): string | null {
  if (w in UNITS || w in TENS || w in HUNDREDS || w in THOUSANDS || w === "מאות" || w === "אלפים") return w;
  // "ועשרים", "וחמש" — the joining vav.
  if (w.length > 1 && w[0] === "ו") return numberWord(w.slice(1));
  return null;
}

/** A number written in Hebrew words — "שלוש מאות וחמישים" is 350. */
export function hebrewWordsToNumber(text: string): number | null {
  const words = tokens(text).map(numberWord);
  if (words.length === 0 || words.some((w) => w === null)) return null;
  let total = 0;
  let current = 0;
  let pendingUnit = 0; // a unit that may yet turn into a teen ("שלוש עשרה")
  const flushUnit = () => { current += pendingUnit; pendingUnit = 0; };
  for (const w of words as string[]) {
    if (w in UNITS) {
      flushUnit();
      pendingUnit = UNITS[w];
    } else if (w in TENS) {
      const v = TENS[w];
      if (v === 10 && pendingUnit) { current += pendingUnit + 10; pendingUnit = 0; }
      else { flushUnit(); current += v; }
    } else if (w in HUNDREDS) {
      flushUnit();
      current += HUNDREDS[w];
    } else if (w === "מאות") {
      const n = pendingUnit || 1;
      pendingUnit = 0;
      current += n * 100;
    } else if (w === "אלפיים") {
      flushUnit();
      total += 2000 + current * 1000;
      current = 0;
    } else if (w === "אלפים" || w === "אלף") {
      flushUnit();
      total += (current || 1) * 1000;
      current = 0;
    }
  }
  flushUnit();
  return total + current;
}

/** The first number in the answer, in digits or in words. */
export function parseNumber(text: string): number | null {
  const digits = (text ?? "").match(/\d[\d,]*(?:\.\d+)?/);
  if (digits) {
    const n = Number(digits[0].replace(/,/g, ""));
    if (Number.isFinite(n)) {
      // "5 אלף" / "2 מאות" — digits with a multiplier after them.
      const after = normalizeUtterance(text.slice((digits.index ?? 0) + digits[0].length)).split(" ")[0];
      if (after === "אלף" || after === "אלפים") return n * 1000;
      if (after === "מאות") return n * 100;
      return n;
    }
  }
  const words = tokens(text).filter((w) => numberWord(w) !== null);
  if (words.length === 0) return null;
  return hebrewWordsToNumber(words.join(" "));
}

// ── Dates and times ─────────────────────────────────────────────────────────

export const HEBREW_MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];
const MONTH_ALIASES: Record<string, number> = { "מרס": 3 };

function monthOf(word: string): number | null {
  const direct = HEBREW_MONTHS.indexOf(word);
  if (direct >= 0) return direct + 1;
  if (word in MONTH_ALIASES) return MONTH_ALIASES[word];
  // "בנובמבר", "לנובמבר", "ונובמבר"
  if (word.length > 2 && "בלהו".includes(word[0])) return monthOf(word.slice(1));
  return null;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** "YYYY-MM-DD" for a date in the device's own time zone. */
export function isoLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** The year that puts day/month closest to today — "28 בדצמבר" said in January is last year. */
function nearestYear(m: number, d: number, now: Date): number {
  const y = now.getFullYear();
  let best = y;
  let bestDiff = Infinity;
  for (const cand of [y - 1, y, y + 1]) {
    if (!validDate(cand, m, d)) continue;
    const diff = Math.abs(new Date(cand, m - 1, d).getTime() - now.getTime());
    if (diff < bestDiff) { bestDiff = diff; best = cand; }
  }
  return best;
}

function fullYear(y: number): number {
  return y < 100 ? 2000 + y : y;
}

const RELATIVE_DAYS: Record<string, number> = {
  "היום": 0, "אתמול": -1, "שלשום": -2, "מחר": 1, "מחרתיים": 2,
};

/** A spoken date as "YYYY-MM-DD", or null when there is none in it. */
export function parseSpokenDate(text: string, now: Date = new Date()): string | null {
  const raw = text ?? "";
  const words = tokens(raw);

  for (const w of words) {
    const stripped = w.length > 2 && "בול".includes(w[0]) && w.slice(1) in RELATIVE_DAYS ? w.slice(1) : w;
    if (stripped in RELATIVE_DAYS) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + RELATIVE_DAYS[stripped]);
      return isoLocalDate(d);
    }
  }

  const iso = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (validDate(y, m, d)) return `${y}-${pad(m)}-${pad(d)}`;
  }

  const numeric = raw.match(/(\d{1,2})\s*[./]\s*(\d{1,2})(?:\s*[./]\s*(\d{2,4}))?/);
  if (numeric) {
    const d = Number(numeric[1]);
    const m = Number(numeric[2]);
    const y = numeric[3] ? fullYear(Number(numeric[3])) : nearestYear(m, d, now);
    if (validDate(y, m, d)) return `${y}-${pad(m)}-${pad(d)}`;
  }

  const monthIdx = words.findIndex((w) => monthOf(w) !== null);
  if (monthIdx >= 0) {
    const m = monthOf(words[monthIdx])!;
    // The day comes before the month: "ה-12 בנובמבר", "שתים עשרה בנובמבר".
    let d: number | null = null;
    for (let take = Math.min(3, monthIdx); take >= 1 && d === null; take--) {
      const chunk = words.slice(monthIdx - take, monthIdx).map((w) => (w.length > 1 && /^[בהל]\d+$/.test(w) ? w.slice(1) : w));
      const asNumber = chunk.length === 1 && /^\d{1,2}$/.test(chunk[0]) ? Number(chunk[0]) : hebrewWordsToNumber(chunk.join(" "));
      if (asNumber !== null && asNumber >= 1 && asNumber <= 31) d = asNumber;
    }
    if (d === null) return null;
    const yearWord = words.slice(monthIdx + 1).find((w) => /^\d{2,4}$/.test(w));
    const y = yearWord ? fullYear(Number(yearWord)) : nearestYear(m, d, now);
    if (validDate(y, m, d)) return `${y}-${pad(m)}-${pad(d)}`;
  }
  return null;
}

/**
 * A spoken time of day as "HH:mm", or null. "בשעה שש בערב" is 18:00.
 *
 * Inside a longer answer only a number after "בשעה" is a time — "עד 12
 * בדצמבר" names a day. `bare` is for an answer to "באיזו שעה?", where the
 * number on its own is the hour.
 */
export function parseSpokenTime(text: string, opts: { bare?: boolean } = {}): string | null {
  const raw = text ?? "";
  const words = tokens(raw);
  const evening = words.some((w) => ["בערב", "ערב", "בלילה", "לילה"].includes(w))
    || /אחר(י)? ה?צהריים/.test(normalizeUtterance(raw));
  const morning = words.some((w) => ["בבוקר", "בוקר"].includes(w));

  let h: number | null = null;
  let min = 0;
  const clock = raw.match(/(\d{1,2}):(\d{2})/);
  if (clock) {
    h = Number(clock[1]);
    min = Number(clock[2]);
  } else {
    const at = words.findIndex((w) => w === "בשעה" || w === "שעה" || w === "לשעה");
    let after: string[] = [];
    if (at >= 0) after = words.slice(at + 1);
    else if (opts.bare) {
      const start = words.findIndex((w) => /^\d{1,2}$/.test(w) || numberWord(w) !== null);
      if (start >= 0) after = words.slice(start);
    }
    const numberWords: string[] = [];
    for (const w of after) {
      if (/^\d{1,2}$/.test(w)) { numberWords.push(w); break; }
      if (numberWord(w) === null) break;
      numberWords.push(w);
    }
    if (numberWords.length) {
      h = /^\d+$/.test(numberWords[0]) ? Number(numberWords[0]) : hebrewWordsToNumber(numberWords.join(" "));
    }
    if (h !== null && after.includes("וחצי")) min = 30;
    if (h !== null && after.includes("ורבע")) min = 15;
  }
  if (h === null || h > 24 || min > 59) return null;
  if (evening && h < 12) h += 12;
  if (morning && h === 12) h = 0;
  if (h === 24) h = 0;
  return `${pad(h)}:${pad(min)}`;
}

/** "12 בנובמבר 2026" — how she reads a stored date back. */
export function speakableDate(iso: string | undefined): string {
  const m = (iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/);
  if (!m) return iso ?? "";
  const text = `${Number(m[3])} ב${HEBREW_MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return m[4] ? `${text}, בשעה ${m[4]}` : text;
}

// ── Dictation ───────────────────────────────────────────────────────────────

const FILLERS = new Set(["אה", "אהה", "אההה", "אמ", "אממ", "אממם", "אהמ", "המ", "הממ", "אמממ", "כאילו", "נו"]);

/**
 * What was dictated, tidied for print: hesitations and stutters dropped,
 * spacing fixed, and — for a sentence rather than a name — a full stop.
 */
export function cleanDictation(text: string, opts: { sentence?: boolean } = {}): string {
  const words = (text ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const kept: string[] = [];
  for (const w of words) {
    const bare = normalizeUtterance(w);
    if (FILLERS.has(bare)) continue;
    const prev = kept[kept.length - 1];
    // A stutter — "ה ה", "של של". Longer words repeat on purpose ("מאוד מאוד").
    if (prev && normalizeUtterance(prev) === bare && bare.length > 0 && bare.length <= 3) continue;
    kept.push(w);
  }
  let out = kept.join(" ").replace(/\s+([.,!?;:])/g, "$1").trim();
  if (opts.sentence && out && /[\p{L}\p{N})"״]$/u.test(out)) out += ".";
  return out;
}

/**
 * Joins the pieces a recogniser reports into one transcript. Some engines
 * (iOS among them) report each piece as everything heard so far, so a piece
 * that starts with what is already there replaces it instead of repeating it.
 */
export function mergeTranscriptSegments(segments: string[]): string {
  let out = "";
  for (const raw of segments) {
    const seg = (raw ?? "").trim();
    if (!seg) continue;
    const a = normalizeUtterance(out);
    const b = normalizeUtterance(seg);
    if (!a) out = seg;
    else if (b.startsWith(a)) out = seg;
    else if (a.endsWith(b) || a.includes(b)) continue;
    else out = `${out} ${seg}`;
  }
  return out.trim();
}
