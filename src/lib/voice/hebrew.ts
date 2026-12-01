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

// ── Commands ────────────────────────────────────────────────────────────────
//
// A command is recognised by what it means, not by one fixed sentence:
// "דלג", "לדלג", "אפשר לדלג", "בוא נדלג על זה" and "לשאלה הבאה" all skip.
// An answer counts as a command only when every word in it is either a word
// of that one command or a word people say around one ("אפשר", "בוא",
// "בבקשה", "על זה"). One other word — "יש לחזור ולתקן את המעקה" — and it is
// an answer to be written down, not a command.

export type VoiceCommand = "skip" | "back" | "stop" | "repeat" | "help" | "wait";
export type ItemCommand = "delete" | "attach";

const COMMAND_WORDS: Record<"skip" | "back" | "stop", string[]> = {
  skip: [
    "דלג", "דלגי", "תדלג", "תדלגי", "לדלג", "נדלג", "מדלג", "מדלגת", "מדלגים", "דלגו", "דילוג",
    "הבא", "הבאה", "הלאה", "המשך", "תמשיך", "תמשיכי", "להמשיך", "נמשיך", "ממשיכים",
    "פאס", "ריק", "אין",
  ],
  back: [
    "חזור", "חזרי", "תחזור", "תחזרי", "לחזור", "נחזור", "חוזרים", "חזרה", "אחורה",
    "הקודם", "הקודמת", "קודם", "קודמת", "תקן", "תקני", "תתקן", "תתקני", "לתקן", "נתקן", "טעות", "טעיתי",
  ],
  // Not "סגור" or "יציאה": a gate can be closed and a finding can be an exit.
  stop: [
    "עצור", "עצרי", "תעצור", "תעצרי", "לעצור", "נעצור", "עוצרים",
    "סיים", "סיימי", "תסיים", "תסיימי", "לסיים", "נסיים", "מסיימים", "סיום", "סיימנו",
    "די", "מספיק", "צא", "צאי", "לצאת", "ביי", "להתראות",
  ],
};

const COMMAND_FILLER = new Set([
  "אפשר", "בוא", "בואי", "בואו", "כן", "לא", "אז", "בבקשה", "תודה", "יאללה", "נו", "טוב", "אוקיי", "אוקי",
  "את", "זה", "זאת", "על", "עליה", "עליו", "עליהם", "אותה", "אותו", "השאלה", "שאלה", "לשאלה", "לשאלות",
  "הזאת", "הזה", "הזו", "פשוט", "רק", "אני", "רוצה", "נא", "עכשיו", "כבר", "בינתיים", "לי", "לך",
  "תעשי", "תעשה", "ממש", "קדימה", "אחד", "אחת", "שלב", "לשלב", "בשאלה",
]);

const REPEAT_PHRASES = [
  "שוב", "עוד פעם", "עוד הפעם", "פעם נוספת", "מה", "מה אמרת", "מה שאלת", "מה השאלה", "סליחה",
  "לא שמעתי", "לא הבנתי", "לא שמעתי אותך", "לא הבנתי אותך", "לא הבנתי את השאלה",
  "תחזרי על השאלה", "חזרי על השאלה", "חזור על השאלה", "תחזור על השאלה", "לחזור על השאלה", "תחזרי על זה",
  "תגידי שוב", "תגיד שוב", "תשאלי שוב", "תשאל שוב", "שאלי שוב",
];
const HELP_PHRASES = ["עזרה", "פקודות", "מה אפשר להגיד", "מה אפשר לומר", "מה אני יכול להגיד", "מה אני יכול לומר"];
/** "Wait" — at a junction, she holds the question instead of writing "רגע". */
const WAIT_PHRASES = [
  "רגע", "שנייה", "שניה", "חכי", "חכה", "רגע אחד", "שנייה אחת", "תני לי רגע", "תן לי רגע",
  "המתיני", "חכי רגע", "רק רגע", "רגע רגע", "חכי שנייה",
];
/** "That's wrong", "what did you write?" — back to the answer before, read out. */
const BACK_PHRASES = [
  "לא נכון", "זה לא נכון", "רשמת לא נכון", "רשמת לא טוב", "כתבת לא נכון", "טעית", "לא מה שאמרתי",
  "זה לא מה שאמרתי", "מה רשמת", "מה כתבת", "תקריאי", "תקריאי לי", "מה רשום", "תקני את זה",
];
const SKIP_PHRASES = [
  "לא יודע", "לא יודעת", "לא זוכר", "לא זוכרת", "אין לי מושג", "אין לי", "להשאיר ריק", "תשאירי ריק", "תשאיר ריק",
  "לא בטוח", "לא בטוחה", "סיימתי", "אין מה להוסיף", "אין מה לרשום", "אין הערות", "אין הערה",
];

/** The word as said, and without a joining "ו" ("ונמשיך"). */
function bareForms(w: string): string[] {
  return w.length >= 3 && w[0] === "ו" ? [w, w.slice(1)] : [w];
}

function commandOfWord(w: string): "skip" | "back" | "stop" | null {
  for (const f of bareForms(w)) {
    for (const c of ["skip", "back", "stop"] as const) {
      if (COMMAND_WORDS[c].includes(f)) return c;
    }
  }
  return null;
}

/** The phrase is in the answer, and everything around it is filler. */
function phraseWithFiller(words: string[], phrases: string[]): boolean {
  for (const phrase of phrases) {
    const p = tokens(phrase);
    for (let i = 0; i + p.length <= words.length; i++) {
      if (!p.every((x, j) => words[i + j] === x)) continue;
      const rest = [...words.slice(0, i), ...words.slice(i + p.length)];
      if (rest.every((w) => COMMAND_FILLER.has(w))) return true;
    }
  }
  return false;
}

export function detectCommand(text: string): VoiceCommand | null {
  const words = tokens(text);
  if (words.length === 0 || words.length > 7) return null;
  if (phraseWithFiller(words, HELP_PHRASES)) return "help";
  if (phraseWithFiller(words, REPEAT_PHRASES)) return "repeat";
  if (phraseWithFiller(words, WAIT_PHRASES)) return "wait";
  if (phraseWithFiller(words, BACK_PHRASES)) return "back";
  if (phraseWithFiller(words, SKIP_PHRASES)) return "skip";
  let found: "skip" | "back" | "stop" | null = null;
  for (const w of words) {
    const c = commandOfWord(w);
    if (c) {
      if (found && found !== c) return null; // "חזור ותמשיך" — not one command
      found = c;
    } else if (!COMMAND_FILLER.has(w)) {
      return null; // a word that is neither: this is an answer
    }
  }
  return found;
}

// Inside a finding: join this photo to the one before, or drop it.
const ATTACH_CORE = ["אותו", "אותה", "לקודם", "לקודמת", "בקודם"];
const ATTACH_VERBS = ["צרף", "צרפי", "תצרף", "תצרפי", "לצרף", "נצרף", "שייך", "שייכת", "המשך", "גם"];
const ATTACH_OK = new Set([
  ...ATTACH_CORE, ...ATTACH_VERBS, "הקודם", "הקודמת", "קודם", "ממצא", "אלמנט", "מפגע", "דבר",
  "לממצא", "לאלמנט", "למפגע", "הממצא", "האלמנט", "המפגע", "של", "זה", "זאת", "היא", "הוא", "את",
  "תמונה", "התמונה", "הזאת", "הזו", "תוסיף", "תוסיפי", "להוסיף", "תכניסי", "להכניס", "כן", "בבקשה", "אותם",
]);
const DELETE_CORE = [
  "מחק", "מחקי", "תמחק", "תמחקי", "למחוק", "נמחק", "מחיקה",
  "תוריד", "תורידי", "להוריד", "הורד", "הורידי", "לזרוק", "תזרקי", "זרוק", "רלוונטי", "רלוונטית",
];
const DELETE_OK = new Set([
  ...DELETE_CORE, "את", "זה", "זאת", "התמונה", "תמונה", "הזאת", "הזו", "הזה", "הממצא", "האלמנט", "המפגע",
  "ממצא", "בבקשה", "לא", "צריך", "בלי", "היא", "הוא", "ממש", "פשוט", "כן", "אותה", "אותו", "בכלל",
]);

export function detectItemCommand(text: string): ItemCommand | null {
  const words = tokens(text);
  if (words.length === 0 || words.length > 7) return null;
  const has = (list: string[]) => words.some((w) => list.includes(w));
  if (words.every((w) => ATTACH_OK.has(w)) && (has(ATTACH_CORE) || (has(ATTACH_VERBS) && has(["הקודם", "הקודמת", "קודם"])))) {
    return "attach";
  }
  // "דלג על התמונה הזאת" — the photo, not just the question.
  const photoWord = has(["התמונה", "תמונה", "בתמונה"]);
  if (photoWord && words.some((w) => commandOfWord(w) === "skip")
    && words.every((w) => commandOfWord(w) === "skip" || DELETE_OK.has(w) || COMMAND_FILLER.has(w))) {
    return "delete";
  }
  if (words.every((w) => DELETE_OK.has(w))) {
    const photo = photoWord;
    if (has(DELETE_CORE) || (has(["בלי"]) && photo) || (has(["צריך"]) && has(["לא"]) && (photo || has(["את"])))) {
      return "delete";
    }
  }
  return null;
}

// ── Yes / no ────────────────────────────────────────────────────────────────
//
// Read by intent too: "יש לי", "תוסיפי", "בטח", "אין בעיה" are a yes; "אין",
// "זהו", "לא צריך", "אל תשימי" are a no. The first word that decides, decides.

const YES_WORDS = new Set([
  // "כאן" and "קן" are how a recogniser often writes a short "כן".
  "כן", "כאן", "קן", "נכון", "בטח", "בהחלט", "אכן", "חיובי", "אישור", "מאשר", "מאשרת", "בדיוק",
  "כמובן", "בוודאי", "ודאי", "ברור", "מסכים", "מסכימה", "יש", "רוצה", "צריך",
  "מתקיים", "מתקיימת", "מתקיימים", "מתקיימות", "קיים", "קיימת", "קיימים", "קיימות", "תקין", "תקינה", "תקינים",
  "להוסיף", "תוסיף", "תוסיפי", "הוסף", "הוסיפי", "נוסיף", "לשים", "תשים", "תשימי", "שים", "שימי", "נשים",
  "להכניס", "תכניס", "תכניסי", "הכנס", "הכניסי", "נכניס", "למלא", "תמלא", "תמלאי", "מלא", "מלאי", "נמלא",
  "לעשות", "תעשה", "תעשי", "נעשה",
]);
/** A yes only when nothing else in the answer says otherwise: "טוב, דלג" is a skip. */
const WEAK_YES = new Set(["טוב", "בסדר", "אוקיי", "אוקי", "סבבה", "יופי", "קדימה", "יאללה"]);
const NO_WORDS = new Set([
  "לא", "אין", "שלילי", "אל", "זהו", "סיימתי", "סיימנו", "מספיק", "די",
  "לשנות", "תשני", "שני", "תשנה", "שנה", "נשנה",
]);
const YES_PHRASES = ["אין בעיה", "לא בעיה", "אין שום בעיה", "למה לא", "בטח שכן"];
const NO_PHRASES = ["בטח שלא", "ממש לא", "בכלל לא", "לא תודה", "זה הכל", "זה הכול", "אין צורך"];
const UNSURE_AFTER_NO = new Set(["יודע", "יודעת", "בטוח", "בטוחה", "זוכר", "זוכרת", "שמעתי", "הבנתי"]);

function containsTokens(words: string[], phrase: string): boolean {
  const p = tokens(phrase);
  for (let i = 0; i + p.length <= words.length; i++) if (p.every((x, j) => words[i + j] === x)) return true;
  return false;
}

/** "שכן", "וכן", "שלא" — yes and no with a joining letter in front. */
function yesNoForms(w: string): string[] {
  return w.length >= 3 && "ושה".includes(w[0]) ? [w, w.slice(1)] : [w];
}

/**
 * true for a yes, false for a no, null when it is neither — or when it is a
 * command ("טוב, דלג"). `extra` adds words that answer this question only:
 * "תשאירי" keeps a date but refuses a deletion.
 */
export function parseYesNo(text: string, extra: { yes?: string[]; no?: string[] } = {}): boolean | null {
  const words = tokens(text);
  if (words.length === 0) return null;
  if (YES_PHRASES.some((p) => containsTokens(words, p))) return true;
  if (NO_PHRASES.some((p) => containsTokens(words, p))) return false;
  if (words[0] === "לא" && UNSURE_AFTER_NO.has(words[1] ?? "")) return null;
  let weak = false;
  for (const w of words) {
    const forms = yesNoForms(w);
    if (forms.some((f) => extra.no?.includes(f))) return false;
    if (forms.some((f) => extra.yes?.includes(f))) return true;
    if (forms.some((f) => NO_WORDS.has(f))) return false;
    if (forms.some((f) => YES_WORDS.has(f))) return true;
    if (forms.some((f) => WEAK_YES.has(f))) { weak = true; continue; }
    if (commandOfWord(w)) return null;
  }
  return weak ? true : null;
}

/**
 * Only a yes — "כן", "כן יש", "יש לי" — to a question that wants the words
 * themselves ("יש פסקת הקדמה?"). She asks for them rather than writing "כן".
 */
const YES_ONLY = new Set([
  "כן", "יש", "לי", "בטח", "אכן", "נכון", "אוקיי", "אוקי", "טוב", "בסדר", "יאללה", "קדימה", "אז", "אממ", "אה",
  "רוצה", "להוסיף", "בהחלט", "כאן",
]);
export function isYesOnly(text: string): boolean {
  const words = tokens(text);
  return words.length > 0 && words.every((w) => YES_ONLY.has(w));
}

/**
 * Only an acknowledgement — "תודה", "מעולה", "יופי" — said after she reads an
 * answer back, over the next question. It answers nothing.
 */
const ACK_ONLY = new Set([
  "תודה", "רבה", "מעולה", "יופי", "אחלה", "סבבה", "מצוין", "מצויין", "נהדר", "יפה", "כל", "הכבוד", "וואו", "פצצה",
]);
export function isAckOnly(text: string): boolean {
  const words = tokens(text);
  return words.length > 0 && words.every((w) => ACK_ONLY.has(w));
}

/** "I'm ready" after a wait: ask the question again. */
const READY = new Set([
  "מוכן", "מוכנה", "אוקיי", "אוקי", "טוב", "יאללה", "קדימה", "כן", "נמשיך", "תמשיכי", "תמשיך", "בסדר",
  "אפשר", "אני", "זהו", "סיימתי", "בוא", "בואי", "שאלי", "תשאלי",
]);
export function isReady(text: string): boolean {
  const words = tokens(text);
  return words.length > 0 && words.every((w) => READY.has(w));
}

// ── "Another one?" ─────────────────────────────────────────────────────────

export type AnotherAnswer = "photo" | "noPhoto" | "yes" | "no";

const PHOTO_WORDS = ["תמונה", "תמונות", "גלריה", "צילום", "צילומים", "מצולם", "מצולמת"];

function isPhotoWord(w: string): boolean {
  return PHOTO_WORDS.some((p) => w === p || (w.length === p.length + 1 && "בלהמוש".includes(w[0]) && w.slice(1) === p) || w === `מה${p}`);
}

/**
 * The answer to "להוסיף עוד ממצא?": with a photo ("עם תמונה", "יש לי עוד
 * תמונות"), without one ("בלי תמונה", "כן, בלי"), a plain yes, or no ("לא",
 * "זהו", "אין עוד").
 */
export function parseAnother(text: string): AnotherAnswer | null {
  const words = tokens(text);
  if (words.length === 0) return null;
  const yn = parseYesNo(text);
  const photo = words.some(isPhotoWord);
  const without = words.some((w) => w === "בלי" || w === "ללא");
  const withWord = words.some((w) => w === "עם");
  if (without) return "noPhoto";
  if (yn === false && !withWord) return "no";
  if (withWord || photo) return "photo";
  if (yn === true) return "yes";
  if (words.some((w) => ["עוד", "נוסף", "נוספת", "ממצא", "אלמנט", "מפגע"].includes(w))) return "yes";
  return null;
}

/**
 * Readings of an answer with the end of her own question taken off the
 * front, most taken off first, the answer as heard last. Over a car's
 * Bluetooth her last words can still be playing when the microphone opens.
 * Something is always left after what is taken off.
 */
export function echoReadings(heard: string, spoken: string): { text: string; cut: string[] }[] {
  const h = (heard ?? "").trim().split(/\s+/).filter(Boolean);
  const s = (spoken ?? "").trim().split(/\s+/).filter(Boolean);
  const n = (w: string) => normalizeUtterance(w);
  const out: { text: string; cut: string[] }[] = [];
  for (let k = Math.min(s.length, h.length - 1); k >= 1; k--) {
    const tail = s.slice(s.length - k);
    if (tail.every((w, i) => n(w) === n(h[i]))) out.push({ text: h.slice(k).join(" "), cut: h.slice(0, k) });
  }
  out.push({ text: (heard ?? "").trim(), cut: [] });
  return out;
}

const COPULA = new Set(["הוא", "היא", "זה", "זו", "הם", "הן"]);

/**
 * The answer to write down, without the end of her own question in front of
 * it. Two words of hers are an echo and come off. One word comes off too —
 * whether the microphone caught it or the consultant said it ("מה הפתרון?"
 * — "הפתרון הוא להחליף את המעקה"), it names the field rather than filling
 * it — together with a "הוא"/"היא" after it, so that answer is written as
 * "להחליף את המעקה". Not when the word starts a phrase of its own ("העסק
 * של משפחת כהן"), and never a word shorter than three letters.
 */
export function stripEcho(heard: string, spoken: string): string {
  const dropCopula = (text: string) => {
    const words = text.trim().split(/\s+/);
    return words.length > 1 && COPULA.has(normalizeUtterance(words[0])) ? words.slice(1).join(" ") : text;
  };
  for (const r of echoReadings(heard, spoken)) {
    if (r.cut.length >= 2) return dropCopula(r.text);
    if (r.cut.length === 1) {
      const cut = normalizeUtterance(r.cut[0]);
      const next = normalizeUtterance(r.text.split(/\s+/)[0] ?? "");
      if (cut.length >= 3 && next !== "של") return dropCopula(r.text);
    }
  }
  return heard;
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

const PREFIXES = "בלהוכש";

/** The word, or the word with a one-letter prefix ("ביציבים", "והאישור"). */
function sameWord(w: string, p: string): boolean {
  return w === p || (w.length === p.length + 1 && PREFIXES.includes(w[0]) && w.slice(1) === p);
}

// Letters a recogniser swaps for one another, because they sound the same:
// "סקר" comes back as "שקר", "אישור" as "עישור". Final forms are the same
// letter, and the vowel letters (א ה ו י) are written or left out at will.
const SOUND_ALIKE: Record<string, string> = {
  "ש": "ס", "ק": "כ", "ח": "כ", "ט": "ת", "ע": "א",
  "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ",
};

/** The word as it sounds: "סקר", "שקר" and "סכר" all come out as "סכר". */
export function phoneticKey(word: string): string {
  const mapped = [...word].map((c) => SOUND_ALIKE[c] ?? c).join("");
  return mapped.replace(/[אהוי]/g, "") || mapped;
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/**
 * Sounds like the keyword: the same phonetic key, or — for keys of three
 * letters or more — one letter off. A prefix and a plural ending are
 * allowed for ("לאישור", "אישורים"). Keys shorter than two letters ("לא")
 * are too short to guess at and must be heard exactly.
 */
function soundsLike(w: string, p: string): boolean {
  const target = phoneticKey(p);
  if (target.length < 2) return false;
  const forms = [w];
  if (w.length >= 4 && PREFIXES.includes(w[0])) forms.push(w.slice(1));
  for (const f of [...forms]) if (f.length >= 5 && /(ים|ות)$/.test(f)) forms.push(f.slice(0, -2));
  return forms.some((f) => {
    const key = phoneticKey(f);
    return key === target || (key.length >= 3 && target.length >= 3 && editDistance(key, target) <= 1);
  });
}

const NEGATIONS = new Set(["לא", "ולא", "שלא", "אין", "בלי"]);

/**
 * Where the phrase last ends in the answer (index after it), or -1. A phrase
 * right after a "לא" is denied, not chosen — "סקר ולא אישור" — unless the
 * phrase itself starts with one ("לא תקין").
 */
function lastEnd(words: string[], phrase: string[], eq: (w: string, p: string) => boolean): number {
  const negatable = !NEGATIONS.has(phrase[0]);
  for (let i = words.length - phrase.length; i >= 0; i--) {
    if (!phrase.every((p, j) => eq(words[i + j], p))) continue;
    if (negatable && i > 0 && NEGATIONS.has(words[i - 1])) continue;
    return i + phrase.length;
  }
  return -1;
}

/**
 * The option the answer names.
 *
 * The option named LAST wins: what the consultant says comes after anything
 * of her own question the microphone may have caught ("…או אישור. סקר").
 * Two options ending at the same word go to the longer phrase, so "לא
 * יציבים" is the unstable option although it ends in "יציבים", and a word
 * heard exactly beats one that only sounds like it. An answer that is only
 * an ordinal ("השני", "אפשרות 2") picks by position.
 */
export function parseChoice<V extends string>(text: string, options: ChoiceOption<V>[]): ChoiceOption<V> | null {
  const words = tokens(text);
  if (words.length === 0) return null;
  let best: { option: ChoiceOption<V>; end: number; exact: boolean; len: number } | null = null;
  const consider = (option: ChoiceOption<V>, end: number, exact: boolean, len: number) => {
    if (end < 0) return;
    const better = !best
      || end > best.end
      || (end === best.end && exact && !best.exact)
      || (end === best.end && exact === best.exact && len > best.len);
    if (better) best = { option, end, exact, len };
  };
  for (const option of options) {
    for (const k of option.keywords) {
      const phrase = tokens(k);
      if (!phrase.length) continue;
      const len = phrase.join(" ").length;
      consider(option, lastEnd(words, phrase, sameWord), true, len);
      consider(option, lastEnd(words, phrase, soundsLike), false, len);
    }
  }
  const found = best as { option: ChoiceOption<V> } | null;
  if (found) return found.option;

  const rest = words.filter((w) => w !== "אפשרות" && w !== "מספר" && w !== "את");
  if (rest.length === 1) {
    const idx = ORDINALS.findIndex((forms) => forms.includes(rest[0]));
    if (idx >= 0 && idx < options.length) return options[idx];
  }
  return null;
}

/** Whether "אחת", "שתיים"… could be read as a keyword of one of the options. */
export function ordinalsClash(options: ChoiceOption[]): boolean {
  const ordinalWords = new Set(ORDINALS.flat());
  return options.some((o) => o.keywords.some((k) => tokens(k).some((w) => ordinalWords.has(w))));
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

const WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const NEXT_WORDS = new Set(["הבא", "הבאה", "הקרוב", "הקרובה"]);
const LAST_WORDS = new Set(["שעבר", "שעברה", "האחרון", "האחרונה", "הקודם", "הקודמת"]);

interface Span { days?: number; months?: number }
const UNITS_OF_TIME: Record<string, Span & { count?: number }> = {
  "יום": { days: 1 }, "ימים": { days: 1 }, "יומיים": { days: 1, count: 2 },
  "שבוע": { days: 7 }, "שבועות": { days: 7 }, "שבועיים": { days: 7, count: 2 },
  "חודש": { months: 1 }, "חודשים": { months: 1 }, "חודשיים": { months: 1, count: 2 },
  "שנה": { months: 12 }, "שנים": { months: 12 }, "שנתיים": { months: 12, count: 2 },
};

function addSpan(now: Date, span: Span, times: number): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (span.months) d.setMonth(d.getMonth() + span.months * times);
  if (span.days) d.setDate(d.getDate() + span.days * times);
  return d;
}

/** The word without a one-letter prefix, when that leaves a word we know. */
function unprefixed(w: string, known: (x: string) => boolean): string | null {
  if (known(w)) return w;
  if (w.length > 2 && "בלהומש".includes(w[0]) && known(w.slice(1))) return w.slice(1);
  if (w.length > 3 && ["מה", "וב", "ול", "שב"].includes(w.slice(0, 2)) && known(w.slice(2))) return w.slice(2);
  return null;
}

/**
 * A spoken date as "YYYY-MM-DD", or null when there is none in it.
 *
 * Besides a day and a month ("12 בנובמבר", "12/11"): "היום", "אתמול",
 * "ה-12 לחודש", "ביום שלישי", "לפני שבוע", "בעוד חודש", "שנה מהיום",
 * "לחצי שנה", "סוף החודש". Where a phrase could go either way — "ביום
 * שלישי" said on a Wednesday — a survey date looks back and a validity date
 * (`future`) looks ahead.
 */
export function parseSpokenDate(text: string, now: Date = new Date(), opts: { future?: boolean } = {}): string | null {
  const raw = text ?? "";
  const words = tokens(raw);
  const future = !!opts.future;
  const has = (set: Set<string>) => words.some((w) => set.has(w));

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

  // The day as a number: digits, "ה-12", or words ("שתים עשרה") just before `idx`.
  const dayBefore = (idx: number): number | null => {
    for (let take = Math.min(3, idx); take >= 1; take--) {
      const chunk = words.slice(idx - take, idx).map((w) => (w.length > 1 && /^[בהל]\d+$/.test(w) ? w.slice(1) : w));
      const n = chunk.length === 1 && /^\d{1,2}$/.test(chunk[0]) ? Number(chunk[0]) : hebrewWordsToNumber(chunk.join(" "));
      if (n !== null && n >= 1 && n <= 31) return n;
    }
    return null;
  };

  const monthIdx = words.findIndex((w) => monthOf(w) !== null);
  if (monthIdx >= 0) {
    const m = monthOf(words[monthIdx])!;
    const d = dayBefore(monthIdx);
    if (d === null) return null;
    const yearWord = words.slice(monthIdx + 1).find((w) => /^\d{2,4}$/.test(w));
    const y = yearWord ? fullYear(Number(yearWord)) : nearestYear(m, d, now);
    if (validDate(y, m, d)) return `${y}-${pad(m)}-${pad(d)}`;
  }

  // "ה-12 לחודש", "ב-3 בחודש שעבר"
  const ofMonth = words.findIndex((w) => w === "לחודש" || w === "בחודש");
  if (ofMonth > 0) {
    const d = dayBefore(ofMonth);
    if (d !== null) {
      const after = words[ofMonth + 1];
      let shift = 0;
      if (after && LAST_WORDS.has(after)) shift = -1;
      else if (after && NEXT_WORDS.has(after)) shift = 1;
      else if (!future && d > now.getDate()) shift = -1;
      else if (future && d < now.getDate()) shift = 1;
      const target = new Date(now.getFullYear(), now.getMonth() + shift, 1);
      if (validDate(target.getFullYear(), target.getMonth() + 1, d)) {
        return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(d)}`;
      }
    }
  }

  // "סוף החודש", "סוף השנה"
  const end = words.findIndex((w) => w === "סוף" || w === "לסוף" || w === "בסוף");
  if (end >= 0) {
    const what = words[end + 1];
    if (what === "החודש") return isoLocalDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    if (what === "השנה") return `${now.getFullYear()}-12-31`;
  }

  // "לפני שבוע", "בעוד חודשיים", "שלושה חודשים מהיום", "לשנה", "לחצי שנה"
  const half = words.findIndex((w) => ["חצי", "לחצי", "בעוד חצי"].includes(w));
  if (half >= 0 && unprefixed(words[half + 1] ?? "", (x) => x === "שנה")) {
    const back = words.slice(0, half).includes("לפני");
    return isoLocalDate(addSpan(now, { months: 6 }, back ? -1 : 1));
  }
  for (let i = 0; i < words.length; i++) {
    const unitWord = unprefixed(words[i], (x) => x in UNITS_OF_TIME);
    if (!unitWord) continue;
    const unit = UNITS_OF_TIME[unitWord];
    const prefixedL = words[i] !== unitWord && words[i][0] === "ל"; // "לשנה" — for a year
    const before = words.slice(Math.max(0, i - 3), i);
    const after = words.slice(i + 1, i + 3);
    const back = before.includes("לפני");
    // Only the word right after the unit says which way: in "יום שלישי הבא"
    // the "הבא" belongs to Tuesday, not to "יום".
    const ahead = before.some((w) => w === "בעוד" || w === "עוד" || w === "תוך" || w === "למשך")
      || after[0] === "מהיום" || after[0] === "מעכשיו" || NEXT_WORDS.has(after[0] ?? "")
      || prefixedL;
    if (!back && !ahead) continue;
    let count = unit.count ?? 1;
    const prev = words[i - 1];
    if (prev && !unit.count) {
      const n = /^\d+$/.test(prev) ? Number(prev) : hebrewWordsToNumber(prev);
      if (n !== null && n > 0) count = n;
    }
    return isoLocalDate(addSpan(now, unit, back ? -count : count));
  }

  // "ביום שלישי", "שלישי הבא", "בשבת שעברה"
  for (let i = 0; i < words.length; i++) {
    const dayWord = unprefixed(words[i], (x) => WEEKDAYS.includes(x));
    if (!dayWord) continue;
    const prev = words[i - 1] ?? "";
    const next = words[i + 1] ?? "";
    const named = ["יום", "ביום", "ליום", "מיום", "עד"].includes(prev) || dayWord === "שבת" || NEXT_WORDS.has(next) || LAST_WORDS.has(next);
    if (!named) continue;
    const target = WEEKDAYS.indexOf(dayWord);
    const today = now.getDay();
    let delta: number;
    if (NEXT_WORDS.has(next)) delta = ((target - today + 7) % 7) || 7;
    else if (LAST_WORDS.has(next)) delta = -(((today - target + 7) % 7) || 7);
    else if (future) delta = ((target - today + 7) % 7) || 7;
    else delta = -((today - target + 7) % 7);
    return isoLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta));
  }

  for (const w of words) {
    const stripped = w.length > 2 && "בול".includes(w[0]) && w.slice(1) in RELATIVE_DAYS ? w.slice(1) : w;
    if (stripped in RELATIVE_DAYS) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + RELATIVE_DAYS[stripped]);
      return isoLocalDate(d);
    }
  }
  if (has(new Set(["שבוע"])) && has(NEXT_WORDS)) return isoLocalDate(addSpan(now, { days: 7 }, 1));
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
    const DAY_PARTS = ["בערב", "בבוקר", "בלילה", "בצהריים", "אחר", "אחרי", "וחצי", "ורבע"];
    // "בשש בערב", "ב-6 וחצי": an hour said with "ב" — but "ב-12 בדצמבר" is a day.
    const prefixedHour = words.findIndex((w, i) => {
      const hourWord = w.length > 1 && w[0] === "ב" && numberWord(w.slice(1)) !== null;
      const hourDigits = w === "ב" && /^\d{1,2}$/.test(words[i + 1] ?? "");
      const follows = words[i + (hourDigits ? 2 : 1)] ?? "";
      return (hourWord || hourDigits) && DAY_PARTS.includes(follows);
    });
    let after: string[] = [];
    if (at >= 0) after = words.slice(at + 1);
    else if (prefixedHour >= 0) {
      const w = words[prefixedHour];
      after = w === "ב" ? words.slice(prefixedHour + 1) : [w.slice(1), ...words.slice(prefixedHour + 1)];
    } else if (opts.bare) {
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
