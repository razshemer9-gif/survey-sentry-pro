// The conversation itself: she asks, the consultant answers, the answer is
// written into the report. It talks to the outside world only through
// ConversationIO, so the same run can be driven by a microphone in the car or
// by a list of answers in a test.

import type { ChecklistItem, SurveyReport } from "../types";
import { itemPhotos, itemPhotosPatch } from "../item-photos";
import {
  ChoiceOption,
  ItemCommand,
  VoiceCommand,
  cleanDictation,
  detectCommand,
  detectItemCommand,
  isoLocalDate,
  normalizeUtterance,
  ordinalsClash,
  parseChoice,
  parseNumber,
  parseSpokenDate,
  parseSpokenTime,
  parseYesNo,
  parseAnother,
  isAckOnly,
  isReady,
  isYesOnly,
  echoReadings,
  stripEcho,
} from "./hebrew";
import { PhotoMeta, Visit, groupIntoVisits, visitClock, visitDate } from "./photo-visits";
import {
  FieldInput,
  FieldValue,
  Gate,
  ItemField,
  ItemsSection,
  ReportField,
  ScriptStep,
  isBlankItem,
  speakValue,
} from "./script";

export type Heard =
  | { kind: "speech"; text: string }
  /** A button on the screen: the same commands, for when talking fails. */
  | { kind: "command"; command: VoiceCommand }
  | { kind: "silence" };

export interface PickedPhoto {
  meta: PhotoMeta;
  /** The photo, compressed for the report. Only the chosen ones are loaded. */
  load: () => Promise<string>;
}

export interface ScreenState {
  /** What is being filled in, e.g. "שם הלקוח" or "ממצא 3 · תמונה 2 מתוך 9". */
  label: string;
  prompt: string;
  photo?: string;
}

export interface ConversationIO {
  say(text: string): Promise<void>;
  hear(hint: { long: boolean }): Promise<Heard>;
  /** Waits for photos picked from the gallery; null when none were. */
  pickPhotos(): Promise<PickedPhoto[] | null>;
  show(state: ScreenState): void;
  /** After every answer written, for the log on screen. */
  wrote(label: string, value: string): void;
}

export interface ConversationContext {
  getReport(): SurveyReport;
  apply(fn: (r: SurveyReport) => SurveyReport): void;
  newId(): string;
  now(): Date;
  signal?: AbortSignal;
}

export const GREETING = "היי! בוא נמלא את הדוח יחד. אני שואלת, ואתה עונה בקול, במילים שלך. בכל שלב אפשר לומר: דלג, חזור, רגע, או סיום.";
export const HELP =
  "אפשר פשוט לענות במילים שלך. ויש כמה מילים שאני מכירה: דלג, לשאלה הבאה. חזור, או לא נכון, לשאלה הקודמת. " +
  "רגע, כדי שאחכה. שוב, כדי לשמוע שוב את השאלה. וסיום, כדי לעצור. " +
  "בממצא אפשר גם לומר מחק, או אותו ממצא, כדי לצרף את התמונה לממצא הקודם.";
const NUMBER_WORDS = ["אחת", "שתיים", "שלוש", "ארבע", "חמש", "שש"];
/** "Keep it" — a yes to keeping a date, a no to deleting a finding. */
const KEEP_WORDS = ["להשאיר", "תשאיר", "תשאירי", "השאר", "השאירי", "נשאיר", "תשאירו"];
const DELETE_WORDS = ["מחק", "מחקי", "תמחק", "תמחקי", "למחוק", "נמחק"];
const DONE = "סיימנו! כל מה שאמרת נכתב בדוח ונשמר. אפשר לעבור עליו במסך ולהפיק PDF.";
const STOPPED = "עצרתי. כל מה שאמרת עד עכשיו נשמר.";

class Stop extends Error {
  constructor() { super("stopped"); }
}

type Answer<T> =
  | { kind: "value"; value: T }
  | { kind: "skip" }
  | { kind: "back" }
  | { kind: "item"; command: ItemCommand };

type Parse<T> = (text: string) => T | null;

/** "רשמתי: …." — one full stop, whether or not the value already ends in one. */
function readBack(prefix: string, value: string): string {
  return `${prefix}: ${value.replace(/[.!?…\s]+$/u, "")}.`;
}

export type ConversationResult = "done" | "stopped";

export async function runConversation(
  steps: ScriptStep[],
  io: ConversationIO,
  ctx: ConversationContext,
): Promise<ConversationResult> {
  const check = () => {
    if (ctx.signal?.aborted) throw new Stop();
  };
  const say = async (text: string) => {
    check();
    await io.say(text);
    check();
  };

  /**
   * One question, until it has an answer she can use. Two silences or two
   * answers she cannot make sense of move on, so a quiet car never stalls
   * the whole report on one field.
   *
   * An answer is read in this order: a request to hear the question again;
   * a delete or attach inside a finding; the answer itself when the question
   * wants a yes, a no or a choice ("אין" answers "יש פערים?"); a command; and
   * last, the answer as something to write down. Each is tried first with an
   * echo of her own question taken off the front, then on the answer as heard.
   */
  async function ask<T>(
    screen: ScreenState,
    parse: Parse<T>,
    opts: {
      long?: boolean;
      retry?: string;
      answersFirst?: boolean;
      itemCommands?: boolean;
      intro?: string;
      /** Dictation is written as said, so only a clear echo is taken off it. */
      dictation?: boolean;
      /** A last, simpler way to ask, after two answers she could not use. */
      giveUp?: () => Promise<Answer<T>>;
    } = {},
  ): Promise<Answer<T>> {
    let speech = opts.intro ? `${opts.intro} ${screen.prompt}` : screen.prompt;
    let silences = 0;
    let misses = 0;
    /** An answer already heard — said while she was waiting — to read before asking again. */
    let pending: Heard | null = null;
    const skipped = async (): Promise<Answer<T>> => {
      await say("דילגתי.");
      return { kind: "skip" };
    };
    for (;;) {
      io.show(screen);
      let heard: Heard;
      const spoken = pending ? "" : speech;
      if (pending) {
        heard = pending;
        pending = null;
      } else {
        if (speech) await say(speech);
        heard = await io.hear({ long: !!opts.long });
      }
      check();

      if (heard.kind === "silence") {
        silences++;
        if (silences >= 2) {
          await say("לא שמעתי תשובה, אז אני ממשיכה.");
          return { kind: "skip" };
        }
        speech = `לא שמעתי. ${screen.prompt}`;
        continue;
      }

      let command: VoiceCommand | null = null;
      if (heard.kind === "command") {
        command = heard.command;
      } else {
        const readings = echoReadings(heard.text, spoken).map((r) => r.text);
        const firstOf = <R,>(fn: (t: string) => R | null): R | null => {
          for (const t of readings) {
            const v = fn(t);
            if (v !== null && v !== undefined) return v;
          }
          return null;
        };
        const asked = firstOf(detectCommand);
        // These come before the answer itself: "לא נכון" is a correction, not a no.
        if (asked === "repeat" || asked === "help" || asked === "wait" || asked === "back") {
          command = asked;
        } else {
          if (opts.itemCommands) {
            const itemCommand = firstOf(detectItemCommand);
            if (itemCommand) return { kind: "item", command: itemCommand };
          }
          if (opts.answersFirst) {
            const value = firstOf(parse);
            if (value !== null) return { kind: "value", value };
          }
          command = asked;
          if (!command) {
            const said = opts.dictation ? stripEcho(heard.text, spoken) : heard.text;
            if (normalizeUtterance(said) === "לא") return skipped();
            // "תודה", "מעולה" — said to her last answer, over this question.
            if (isAckOnly(said)) {
              speech = "";
              continue;
            }
            // "יש פסקת הקדמה?" — "כן": the words are still to come.
            if (opts.dictation && isYesOnly(said)) {
              misses++;
              if (misses >= 3) return skipped();
              await say("בבקשה, אני מקשיבה.");
              speech = "";
              continue;
            }
            const value = opts.answersFirst ? null : opts.dictation ? parse(said) : firstOf(parse);
            if (value !== null) return { kind: "value", value };
            misses++;
            if (misses >= 2) {
              if (opts.giveUp) return opts.giveUp();
              await say("לא הצלחתי להבין, אז אני מדלגת.");
              return { kind: "skip" };
            }
            // Saying what she heard shows whether it was the word or the hearing.
            speech = `לא הבנתי. שמעתי: ${said}. ${opts.retry ?? screen.prompt}`;
            continue;
          }
        }
      }

      switch (command) {
        case "stop": throw new Stop();
        case "skip": return skipped();
        case "back": return { kind: "back" };
        case "help":
          speech = `${HELP} ${screen.prompt}`;
          continue;
        case "wait": {
          await say("בסדר, אני מחכה.");
          // Quietly, for up to about a minute. "מוכן" asks again; anything
          // else said is the answer to the question she is holding.
          let next: Heard | null = null;
          for (let i = 0; i < 6 && !next; i++) {
            const h = await io.hear({ long: true });
            check();
            if (h.kind !== "silence") next = h;
          }
          if (next && !(next.kind === "speech" && isReady(next.text))) pending = next;
          speech = screen.prompt;
          continue;
        }
        case "repeat":
        default:
          speech = screen.prompt;
          continue;
      }
    }
  }

  /** A yes or a no; "back" when the consultant asked to go back instead. */
  async function askYesNoOrBack(
    screen: ScreenState,
    extra: { yes?: string[]; no?: string[] } = {},
  ): Promise<boolean | null | "back"> {
    const res = await ask(screen, (t) => parseYesNo(t, extra), {
      answersFirst: true,
      retry: `אפשר לענות כן או לא. ${screen.prompt}`,
    });
    if (res.kind === "back") return "back";
    return res.kind === "value" ? res.value : null;
  }

  /** A yes or a no, where going back means no. */
  async function askYesNo(screen: ScreenState, extra: { yes?: string[]; no?: string[] } = {}): Promise<boolean | null> {
    const res = await askYesNoOrBack(screen, extra);
    return res === "back" ? null : res;
  }

  // ── Parsing a field's answer ─────────────────────────────────────────────

  interface FieldParser {
    parse: Parse<FieldValue>;
    retry?: string;
    answersFirst?: boolean;
    giveUp?: (screen: ScreenState) => Promise<Answer<FieldValue>>;
  }

  function parserFor(input: FieldInput): FieldParser {
    switch (input.kind) {
      case "text":
        return {
          parse: (t) => {
            const v = cleanDictation(t, { sentence: input.sentence });
            if (!v || normalizeUtterance(v) === "לא") return null;
            return v;
          },
        };
      case "number":
        return { parse: (t) => parseNumber(t), retry: "אפשר לומר מספר, למשל 500." };
      case "yesno":
        return { parse: (t) => parseYesNo(t), retry: "אפשר לענות כן או לא.", answersFirst: true };
      case "choice": {
        const options = input.options as ChoiceOption[];
        // A number is the one answer a recogniser almost never gets wrong —
        // unless "אחת" is itself an answer, as in the priority question.
        const retry = ordinalsClash(options)
          ? `האפשרויות הן: ${options.map((o) => o.label).join(", ")}.`
          : `אפשר לומר את המספר. ${options.map((o, i) => `${NUMBER_WORDS[i]}: ${o.label}`).join(". ")}.`;
        // Two options are one question: "כן או לא: סקר?"
        const giveUp = options.length === 2
          ? async (screen: ScreenState): Promise<Answer<FieldValue>> => {
            const [first, second] = options;
            const res = await ask({ ...screen, prompt: `כן או לא: ${first.label}?` }, (t) => parseYesNo(t), {
              answersFirst: true,
              retry: `אפשר לענות כן או לא. ${first.label}?`,
            });
            if (res.kind === "value") return { kind: "value", value: res.value ? first.value : second.value };
            return res.kind === "back" ? { kind: "back" } : { kind: "skip" };
          }
          : undefined;
        return {
          parse: (t) => parseChoice(t, options)?.value ?? null,
          retry,
          answersFirst: true,
          giveUp,
        };
      }
      case "date":
        return {
          parse: (t) => parseSpokenDate(t, ctx.now(), { future: input.future }),
          retry: input.future
            ? "אפשר לומר למשל: 12 בדצמבר, בעוד חודש, או שנה מהיום."
            : "אפשר לומר למשל: היום, אתמול, או 12 בנובמבר.",
        };
      case "datetime":
        return {
          parse: (t) => {
            const d = parseSpokenDate(t, ctx.now(), { future: input.future });
            const time = parseSpokenTime(t) ?? (d ? null : parseSpokenTime(t, { bare: true }));
            if (!d && !time) return null;
            const day = d ?? isoLocalDate(ctx.now());
            return time ? `${day}T${time}` : day;
          },
          retry: "אפשר לומר למשל: 12 בדצמבר בשעה 6 בערב.",
        };
    }
  }

  function display(input: FieldInput, v: FieldValue): string {
    if (input.kind === "choice") return input.options.find((o) => o.value === v)?.label ?? String(v);
    if (input.kind === "yesno") return v ? "כן" : "לא";
    if (input.kind === "number") return String(v);
    return speakValue(input, String(v));
  }

  /** A date said without a time, for a field that holds both. */
  async function completeDateTime(screen: ScreenState, value: string): Promise<string> {
    if (value.includes("T")) return value;
    const res = await ask(
      { ...screen, prompt: "ובאיזו שעה?" },
      (t) => parseSpokenTime(t, { bare: true }),
      { retry: "אפשר לומר למשל: שש בערב, או 18:00." },
    );
    if (res.kind === "value") return `${value}T${res.value}`;
    await say("אז רשמתי עד סוף היום.");
    return `${value}T23:59`;
  }

  // ── Report fields ────────────────────────────────────────────────────────

  async function runField(step: ReportField, forced: boolean): Promise<"asked" | "skipped" | "back"> {
    const r = ctx.getReport();
    if (step.skipIf?.(r)) return "skipped";
    const current = step.read(r);
    const screen: ScreenState = { label: step.label, prompt: step.prompt };

    if (step.surveyDate && !forced) {
      const createdToday = isoLocalDate(new Date(r.createdAt)) === isoLocalDate(ctx.now());
      if (createdToday) {
        if (!current) ctx.apply((x) => step.write(x, isoLocalDate(ctx.now())));
        return "skipped";
      }
      if (current) {
        const res = await ask(
          { ...screen, prompt: `${step.label} רשום ${speakValue(step.input, current)}. להשאיר אותו?` },
          (t): FieldValue | null => {
            const d = parseSpokenDate(t, ctx.now());
            if (d) return d;
            return parseYesNo(t, { yes: KEEP_WORDS });
          },
          { answersFirst: true, retry: "אפשר לומר כן, או תאריך אחר." },
        );
        if (res.kind === "back") return "back";
        if (res.kind !== "value" || res.value === true) return "asked";
        if (typeof res.value === "string") {
          ctx.apply((x) => step.write(x, res.value as string));
          io.wrote(step.label, speakValue(step.input, res.value));
          await say(`רשמתי ${speakValue(step.input, res.value)}.`);
          return "asked";
        }
        return runField({ ...step, surveyDate: false }, true);
      }
    }

    if (current && !forced) return "skipped";

    const { parse, retry, answersFirst, giveUp } = parserFor(step.input);
    const prompt = forced && current
      ? `${step.label} רשום: ${speakValue(step.input, current)}. כדי להשאיר, תגיד דלג. מה לרשום במקום?`
      : step.prompt;
    const res = await ask({ ...screen, prompt }, parse, {
      long: step.input.kind === "text" && !!step.input.sentence,
      dictation: step.input.kind === "text",
      retry,
      answersFirst,
      giveUp: giveUp && (() => giveUp({ ...screen, prompt })),
    });
    if (res.kind === "back") return "back";
    if (res.kind !== "value") return "asked";

    let value = res.value;
    if (step.input.kind === "datetime") value = await completeDateTime(screen, String(value));
    ctx.apply((x) => step.write(x, value));
    const stored = step.read(ctx.getReport());
    const said = stored ? speakValue(step.input, stored) : display(step.input, value);
    io.wrote(step.label, said);
    await say(readBack(step.input.kind === "choice" || step.input.kind === "yesno" ? "סימנתי" : "רשמתי", said));
    return "asked";
  }

  async function runGate(step: Gate): Promise<boolean | "back"> {
    if (step.skipIf?.(ctx.getReport())) return true;
    const yes = await askYesNoOrBack({ label: step.label, prompt: step.prompt });
    return yes === "back" ? "back" : yes === true;
  }

  // ── Items ────────────────────────────────────────────────────────────────

  const itemById = (id: string): ChecklistItem | undefined => ctx.getReport().items.find((it) => it.id === id);
  const patchItem = (id: string, fn: (it: ChecklistItem) => ChecklistItem) =>
    ctx.apply((r) => ({ ...r, items: r.items.map((it) => (it.id === id ? fn(it) : it)) }));
  const removeItem = (id: string) => ctx.apply((r) => ({ ...r, items: r.items.filter((it) => it.id !== id) }));
  const itemNumber = (id: string) => ctx.getReport().items.findIndex((it) => it.id === id) + 1;

  /** The empty finding a new report opens on is used before a new one is added. */
  function takeItem(sec: ItemsSection, photo?: string): string {
    const blank = ctx.getReport().items.find(isBlankItem);
    const photoPatch = photo ? itemPhotosPatch([photo]) : {};
    if (blank) {
      patchItem(blank.id, (it) => ({ ...it, ...photoPatch }));
      return blank.id;
    }
    const id = ctx.newId();
    const item: ChecklistItem = { id, ...sec.blank(), ...photoPatch };
    ctx.apply((r) => ({ ...r, items: [...r.items, item] }));
    return id;
  }

  let firstItemWalk = true;

  /**
   * Every field of one item that still needs an answer. Returns how it ended:
   * walked through, deleted, or — for a photo — handed to the item before it.
   */
  async function walkItem(
    sec: ItemsSection,
    id: string,
    opts: { isNew: boolean; label: string; photo?: string; intro?: string; canAttach?: boolean },
  ): Promise<"done" | "deleted" | "attach"> {
    const asked: number[] = [];
    const forced = new Set<number>();
    let intro = opts.intro;
    let k = 0;
    const first = firstItemWalk;
    while (k < sec.fields.length) {
      const it = itemById(id);
      if (!it) return "deleted";
      const f: ItemField = sec.fields[k];
      if (f.skipIf?.(it)) { k++; continue; }
      const current = f.read(it);
      const mustAsk = forced.has(k) || !current || (opts.isNew && f.askOnNew);
      if (!mustAsk) { k++; continue; }

      const { parse, retry, answersFirst, giveUp } = parserFor(f.input);
      const prompt = forced.has(k) && current
        ? `${f.label} רשום: ${speakValue(f.input, current)}. כדי להשאיר, תגיד דלג. מה לרשום במקום?`
        : f.prompt(it, { first });
      const screen: ScreenState = { label: opts.label, prompt, photo: opts.photo };
      const res = await ask(screen, parse, {
        long: f.input.kind === "text" && !!f.input.sentence,
        dictation: f.input.kind === "text",
        retry,
        answersFirst,
        itemCommands: true,
        intro,
        giveUp: giveUp && (() => giveUp(screen)),
      });
      intro = undefined;
      firstItemWalk = false;

      if (res.kind === "item") {
        if (res.command === "attach") {
          if (opts.canAttach) return "attach";
          await say(`אין ${sec.noun} קודם לצרף אליו.`);
          forced.add(k);
          continue;
        }
        const sure = await askYesNo(
          { label: opts.label, prompt: `למחוק את ה${sec.noun}${opts.photo ? " ואת התמונה" : ""}?`, photo: opts.photo },
          { yes: DELETE_WORDS, no: KEEP_WORDS },
        );
        if (sure) {
          removeItem(id);
          await say("מחקתי.");
          return "deleted";
        }
        forced.add(k);
        continue;
      }
      if (res.kind === "back") {
        if (asked.length) {
          k = asked.pop()!;
        }
        forced.add(k);
        continue;
      }
      asked.push(k);
      if (res.kind === "value") {
        let value = res.value;
        if (f.input.kind === "datetime") value = await completeDateTime({ label: opts.label, prompt, photo: opts.photo }, String(value));
        patchItem(id, (x) => f.write(x, value));
        const after = itemById(id);
        const stored = after && f.read(after);
        const said = stored ? speakValue(f.input, stored) : display(f.input, value);
        io.wrote(`${opts.label} · ${f.label}`, said);
        if (after?.documentation && f.id === "title" && !after.title) await say("סימנתי כתיעוד.");
        else await say(readBack(f.input.kind === "choice" ? "סימנתי" : "רשמתי", said));
      }
      forced.delete(k);
      k++;
    }
    return "done";
  }

  async function chooseVisit(visits: Visit<PickedPhoto>[], surveyDay: string): Promise<PickedPhoto[]> {
    if (visits.length <= 1) return visits[0]?.photos ?? [];
    const onDay = visits.filter((v) => visitDate(v) === surveyDay);
    if (onDay.length === 1) return onDay[0].photos;
    const candidates = (onDay.length ? onDay : visits).slice(0, 5);
    if (candidates.length === 1) return candidates[0].photos;

    const ordinals = ["הראשון", "השני", "השלישי", "הרביעי", "החמישי"];
    const describe = candidates.map((v, i) => {
      const clock = visitClock(v);
      const count = v.photos.length === 1 ? "תמונה אחת" : `${v.photos.length} תמונות`;
      return `${ordinals[i]}: ${count}${clock ? `, משעה ${clock}` : ", בלי שעת צילום"}`;
    });
    const options: ChoiceOption[] = [
      ...candidates.map((v, i) => ({
        value: String(i),
        label: `הביקור ${ordinals[i]}`,
        keywords: [ordinals[i], `ה${ordinals[i]}`, ...(visitClock(v) ? [visitClock(v)!] : [])],
      })),
      { value: "all", label: "כל התמונות", keywords: ["כולם", "כולן", "הכל", "הכול", "את כולם", "את כולן", "שניהם", "שתיהן", "את שניהם", "את שתיהן"] },
    ];
    const res = await ask(
      {
        label: "בחירת תמונות",
        prompt: `התמונות שבחרת צולמו ב-${candidates.length} מקומות או זמנים שונים. ${describe.join(". ")}. אפשר גם לבחור את כולם. איזה מהם שייך לדוח?`,
      },
      (t) => parseChoice(t, options)?.value ?? null,
      { answersFirst: true, retry: "אפשר לומר: הראשון, השני, או כולם." },
    );
    if (res.kind !== "value") return [];
    if (res.value === "all") return visits.flatMap((v) => v.photos);
    return candidates[Number(res.value)]?.photos ?? [];
  }

  /** Photos from the gallery, each made a finding. `askFirst` asks whether there are any. */
  async function photoStage(sec: ItemsSection, askFirst: boolean): Promise<void | "back"> {
    if (askFirst) {
      const has = await askYesNoOrBack({ label: "תמונות מהגלריה", prompt: "יש לך תמונות מהאתר בגלריה?" });
      if (has === "back") return "back";
      if (!has) return;
    }

    io.show({ label: "בחירת תמונות", prompt: "הקש על 'בחר תמונות' ובחר את התמונות מהיום." });
    await say("הקש על הכפתור, בחר תמונות, ובחר את כל התמונות מהיום. אני אסנן לפי המיקום והשעה. עדיף לעשות את זה כשהרכב עומד.");
    const picked = await io.pickPhotos();
    check();
    if (!picked?.length) {
      await say("לא נבחרו תמונות. ממשיכים.");
      return;
    }

    const visits = groupIntoVisits(picked, (p) => p.meta);
    let chosen = await chooseVisit(visits, ctx.getReport().surveyDate);
    if (!chosen.length) {
      await say("בסדר, בלי תמונות.");
      return;
    }
    const left = picked.length - chosen.length;
    const others = left === 0
      ? ""
      : left === 1
      ? " תמונה אחת אחרת צולמה במקום או ביום אחר, והיא לא תיכנס."
      : ` ${left} תמונות אחרות צולמו במקום או ביום אחר, והן לא ייכנסו.`;
    await say(
      chosen.length === 1
        ? `יש תמונה אחת מהאתר.${others}`
        : `יש ${chosen.length} תמונות מהאתר.${others} נעבור עליהן אחת אחת.`,
    );

    if (sec.coverPhoto && !ctx.getReport().coverPhoto) {
      const first = await chosen[0].load();
      const yes = await askYesNo({
        label: "תמונת שער",
        prompt: "זו התמונה הראשונה. לשים אותה כתמונת השער של הדוח?",
        photo: first,
      });
      if (yes) {
        ctx.apply((r) => ({ ...r, coverPhoto: first }));
        io.wrote("תמונת שער", "התמונה הראשונה");
        chosen = chosen.slice(1);
        await say("שמתי אותה בשער.");
      }
    }

    let previous: string | null = null;
    let toldAttach = false;
    for (let i = 0; i < chosen.length; i++) {
      check();
      const photo = await chosen[i].load();
      const id = takeItem(sec, photo);
      const canAttach = sec.multiPhoto && previous !== null && !!itemById(previous);
      let intro = `תמונה ${i + 1} מתוך ${chosen.length}.`;
      if (canAttach && !toldAttach) {
        intro += ` אם היא שייכת ל${sec.noun} הקודם, תגיד: אותו ${sec.noun}.`;
        toldAttach = true;
      }
      const outcome = await walkItem(sec, id, {
        isNew: true,
        label: `${sec.noun} ${itemNumber(id)} · תמונה ${i + 1} מתוך ${chosen.length}`,
        photo,
        intro,
        canAttach,
      });
      if (outcome === "attach" && previous) {
        const target = previous;
        ctx.apply((r) => {
          const moving = r.items.find((it) => it.id === id);
          if (!moving) return r;
          const items = r.items
            .filter((it) => it.id !== id)
            .map((it) => (it.id === target ? { ...it, ...itemPhotosPatch([...itemPhotos(it), ...itemPhotos(moving)]) } : it));
          return { ...r, items };
        });
        io.wrote(`תמונה ${i + 1}`, `צורפה ל${sec.noun} ${itemNumber(target)}`);
        await say(`צירפתי ל${sec.noun} הקודם.`);
        continue;
      }
      if (outcome === "done") previous = id;
    }
  }

  /** "back" when the first question of the section was answered with "חזור". */
  async function runItems(sec: ItemsSection): Promise<void | "back"> {
    // What is already in the report: the photos taken into findings on site.
    const report = ctx.getReport();
    const existing = report.items.filter((it) => !isBlankItem(it));
    const needing = existing.filter((it) =>
      sec.fields.some((f) => !f.skipIf?.(it) && !f.read(it)),
    );
    if (needing.length) {
      await say(
        needing.length === 1
          ? `יש ${sec.noun} אחד בדוח שחסרים בו פרטים. נשלים אותו.`
          : `יש ${needing.length} ${sec.plural} בדוח שחסרים בהם פרטים. נשלים אותם.`,
      );
      for (const it of needing) {
        const n = itemNumber(it.id);
        if (n <= 0) continue;
        await walkItem(sec, it.id, {
          isNew: false,
          label: `${sec.noun} ${n}`,
          photo: itemPhotos(it)[0],
          intro: `${sec.noun} ${n}${it.title && it.title !== "ממצא חדש" ? `: ${it.title}` : ""}.`,
        });
      }
    }

    const photos = await photoStage(sec, true);
    // Nothing done here yet: back is the question before the findings.
    if (photos === "back" && !needing.length) return "back";

    for (;;) {
      const next = await askAnother(sec);
      if (next === "no") break;
      if (next === "photo") {
        await photoStage(sec, false);
        continue;
      }
      const id = takeItem(sec);
      await walkItem(sec, id, { isNew: true, label: `${sec.noun} ${itemNumber(id)}` });
    }
  }

  /** "להוסיף עוד ממצא?" — with a photo, without one, or no more. */
  async function askAnother(sec: ItemsSection): Promise<"photo" | "noPhoto" | "no"> {
    const screen: ScreenState = { label: sec.plural, prompt: `להוסיף עוד ${sec.noun}?` };
    const res = await ask(screen, parseAnother, {
      answersFirst: true,
      retry: `אפשר לומר: עם תמונה, בלי תמונה, או לא. ${screen.prompt}`,
    });
    if (res.kind !== "value" || res.value === "no") return "no";
    if (res.value !== "yes") return res.value;
    const options: ChoiceOption[] = [
      { value: "photo", label: "עם תמונה", keywords: ["עם", "עם תמונה", "תמונה", "תמונות", "גלריה", "מהגלריה", "צילום"] },
      { value: "noPhoto", label: "בלי תמונה", keywords: ["בלי", "בלי תמונה", "בלי תמונות", "ללא", "ללא תמונה", "לא", "רק טקסט"] },
    ];
    const how = await ask(
      { label: sec.plural, prompt: "עם תמונה מהגלריה, או בלי?" },
      (t) => parseChoice(t, options)?.value ?? null,
      { answersFirst: true, retry: "אפשר לומר: עם תמונה, או בלי תמונה." },
    );
    if (how.kind !== "value") return how.kind === "skip" ? "noPhoto" : "no";
    return how.value === "photo" ? "photo" : "noPhoto";
  }

  // ── The run ──────────────────────────────────────────────────────────────

  try {
    io.show({ label: "GO", prompt: GREETING });
    await say(GREETING);

    const history: number[] = [];
    const forced = new Set<number>();
    let i = 0;
    while (i < steps.length) {
      check();
      const step = steps[i];
      const goBack = async () => {
        if (history.length) i = history.pop()!;
        else await say("זו השאלה הראשונה.");
        forced.add(i);
      };
      if (step.type === "gate") {
        const go = await runGate(step);
        if (go === "back") { await goBack(); continue; }
        if (go) { i++; continue; }
        const to = steps.findIndex((s) => s.id === step.until);
        i = to > i ? to : i + 1;
        continue;
      }
      if (step.type === "items") {
        const outcome = await runItems(step);
        if (outcome === "back" && history.length) { await goBack(); continue; }
        i++;
        continue;
      }
      const wasForced = forced.has(i);
      forced.delete(i);
      const outcome = await runField(step, wasForced);
      if (outcome === "back") {
        await goBack();
        continue;
      }
      // Only a question that was actually asked is somewhere to go back to.
      if (outcome === "asked") history.push(i);
      i++;
    }
    await say(DONE);
    return "done";
  } catch (err) {
    if (err instanceof Stop) {
      try {
        if (!ctx.signal?.aborted) await io.say(STOPPED);
      } catch {
        // the voice itself failed: nothing more to say
      }
      return "stopped";
    }
    throw err;
  }
}
