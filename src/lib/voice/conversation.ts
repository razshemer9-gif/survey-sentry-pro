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
  parseChoice,
  parseNumber,
  parseSpokenDate,
  parseSpokenTime,
  parseYesNo,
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

export const GREETING = "היי! בוא נמלא את הדוח יחד. אני שואלת, ואתה עונה בקול. בכל שלב אפשר לומר: דלג, חזור, או סיום.";
export const HELP =
  "אפשר פשוט לענות. ויש כמה מילים שאני מכירה: דלג, לשאלה הבאה. חזור, לשאלה הקודמת. שוב, כדי לשמוע שוב את השאלה. וסיום, כדי לעצור. " +
  "בממצא אפשר גם לומר מחק, או אותו ממצא, כדי לצרף את התמונה לממצא הקודם.";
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
   */
  async function ask<T>(
    screen: ScreenState,
    parse: Parse<T>,
    opts: { long?: boolean; retry?: string; answersFirst?: boolean; itemCommands?: boolean; intro?: string } = {},
  ): Promise<Answer<T>> {
    let speech = opts.intro ? `${opts.intro} ${screen.prompt}` : screen.prompt;
    let silences = 0;
    let misses = 0;
    for (;;) {
      io.show(screen);
      await say(speech);
      const heard = await io.hear({ long: !!opts.long });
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
        const said = heard.text;
        if (opts.itemCommands) {
          const itemCommand = detectItemCommand(said);
          if (itemCommand) return { kind: "item", command: itemCommand };
        }
        // A yes/no or a choice is read before the commands: "אין" answers
        // "יש פערים?", and "השני" picks an option rather than meaning "next".
        if (opts.answersFirst) {
          const value = parse(said);
          if (value !== null) return { kind: "value", value };
        }
        command = detectCommand(said);
        if (!command && normalizeUtterance(said) === "לא") return { kind: "skip" };
        if (!command) {
          const value = parse(said);
          if (value !== null) return { kind: "value", value };
          misses++;
          if (misses >= 2) {
            await say("לא הצלחתי להבין, אז אני מדלגת.");
            return { kind: "skip" };
          }
          speech = opts.retry ? `לא הבנתי. ${opts.retry}` : `לא הבנתי. ${screen.prompt}`;
          continue;
        }
      }

      switch (command) {
        case "stop": throw new Stop();
        case "skip": return { kind: "skip" };
        case "back": return { kind: "back" };
        case "help":
          speech = `${HELP} ${screen.prompt}`;
          continue;
        case "repeat":
        default:
          speech = screen.prompt;
          continue;
      }
    }
  }

  async function askYesNo(screen: ScreenState): Promise<boolean | null> {
    const res = await ask(screen, parseYesNo, { answersFirst: true, retry: "כן או לא?" });
    return res.kind === "value" ? res.value : null;
  }

  // ── Parsing a field's answer ─────────────────────────────────────────────

  function parserFor(input: FieldInput): { parse: Parse<FieldValue>; retry?: string; answersFirst?: boolean } {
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
        return { parse: (t) => parseYesNo(t), retry: "כן או לא?", answersFirst: true };
      case "choice":
        return {
          parse: (t) => parseChoice(t, input.options as ChoiceOption[])?.value ?? null,
          retry: `האפשרויות הן: ${input.options.map((o) => o.label).join(", ")}.`,
          answersFirst: true,
        };
      case "date":
        return { parse: (t) => parseSpokenDate(t, ctx.now()), retry: "אפשר לומר למשל: היום, אתמול, או 12 בנובמבר." };
      case "datetime":
        return {
          parse: (t) => {
            const d = parseSpokenDate(t, ctx.now());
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
          { ...screen, prompt: `${step.label} רשום ${speakValue(step.input, current)}. להשאיר?` },
          (t): FieldValue | null => {
            const d = parseSpokenDate(t, ctx.now());
            if (d) return d;
            const yn = parseYesNo(t);
            return yn === null ? null : yn;
          },
          { answersFirst: true, retry: "כן, או תאריך אחר." },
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

    const { parse, retry, answersFirst } = parserFor(step.input);
    const prompt = forced && current
      ? `${step.label} רשום: ${speakValue(step.input, current)}. מה לרשום במקום? או דלג, כדי להשאיר.`
      : step.prompt;
    const res = await ask({ ...screen, prompt }, parse, {
      long: step.input.kind === "text" && !!step.input.sentence,
      retry,
      answersFirst,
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

  async function runGate(step: Gate): Promise<boolean> {
    if (step.skipIf?.(ctx.getReport())) return true;
    const yes = await askYesNo({ label: step.label, prompt: step.prompt });
    return yes === true;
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

      const { parse, retry, answersFirst } = parserFor(f.input);
      const prompt = forced.has(k) && current
        ? `${f.label} רשום: ${speakValue(f.input, current)}. מה לרשום במקום? או דלג.`
        : f.prompt(it, { first });
      const res = await ask(
        { label: opts.label, prompt, photo: opts.photo },
        parse,
        { long: f.input.kind === "text" && !!f.input.sentence, retry, answersFirst, itemCommands: true, intro },
      );
      intro = undefined;
      firstItemWalk = false;

      if (res.kind === "item") {
        if (res.command === "attach") {
          if (opts.canAttach) return "attach";
          await say(`אין ${sec.noun} קודם לצרף אליו.`);
          forced.add(k);
          continue;
        }
        const sure = await askYesNo({ label: opts.label, prompt: `למחוק את ה${sec.noun}${opts.photo ? " ואת התמונה" : ""}?`, photo: opts.photo });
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
      return `${ordinals[i]}: ${v.photos.length} תמונות${clock ? `, משעה ${clock}` : ", בלי שעת צילום"}`;
    });
    const options: ChoiceOption[] = [
      ...candidates.map((v, i) => ({
        value: String(i),
        label: `הביקור ${ordinals[i]}`,
        keywords: [ordinals[i], `ה${ordinals[i]}`, ...(visitClock(v) ? [visitClock(v)!] : [])],
      })),
      { value: "all", label: "כל התמונות", keywords: ["כולם", "כולן", "הכל", "הכול", "את כולם", "את כולן"] },
    ];
    const res = await ask(
      {
        label: "בחירת תמונות",
        prompt: `התמונות שבחרת צולמו ב-${candidates.length} מקומות או זמנים שונים. ${describe.join(". ")}. איזה מהם שייך לדוח? אפשר גם לומר: כולם.`,
      },
      (t) => parseChoice(t, options)?.value ?? null,
      { answersFirst: true, retry: "אפשר לומר: הראשון, השני, או כולם." },
    );
    if (res.kind !== "value") return [];
    if (res.value === "all") return visits.flatMap((v) => v.photos);
    return candidates[Number(res.value)]?.photos ?? [];
  }

  async function photoStage(sec: ItemsSection): Promise<void> {
    const has = await askYesNo({
      label: "תמונות מהגלריה",
      prompt: `יש לך בגלריה תמונות מהאתר שעוד לא בדוח?`,
    });
    if (!has) return;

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

  async function runItems(sec: ItemsSection): Promise<void> {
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

    await photoStage(sec);

    for (;;) {
      const more = await askYesNo({ label: sec.plural, prompt: `להוסיף ${sec.noun} נוסף, בלי תמונה?` });
      if (!more) break;
      const id = takeItem(sec);
      await walkItem(sec, id, { isNew: true, label: `${sec.noun} ${itemNumber(id)}` });
    }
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
      if (step.type === "gate") {
        const go = await runGate(step);
        if (go) { i++; continue; }
        const to = steps.findIndex((s) => s.id === step.until);
        i = to > i ? to : i + 1;
        continue;
      }
      if (step.type === "items") {
        await runItems(step);
        i++;
        continue;
      }
      const wasForced = forced.has(i);
      forced.delete(i);
      const outcome = await runField(step, wasForced);
      if (outcome === "back") {
        if (history.length) i = history.pop()!;
        else await say("זו השאלה הראשונה.");
        forced.add(i);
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
