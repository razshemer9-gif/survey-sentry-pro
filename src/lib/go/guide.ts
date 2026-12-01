// Guided GO: she reads out what the report still needs, heading by heading,
// and the consultant answers in his own words — or says more than was asked,
// which is written in too. This file decides what to ask next and what an
// answer was; the hook (use-go) does the talking and the listening.
//
// The questions are the voice script's own (lib/voice/script): every report
// type, field by field, in the order the editor shows it.

import type { ChecklistItem, SurveyReport } from "../types";
import { normalizeUtterance, parseChoice, parseYesNo, detectCommand, type VoiceCommand } from "../voice/hebrew";
import {
  ELEMENT_STATUS_OPTIONS,
  Gate,
  ItemsSection,
  PRIORITY_OPTIONS,
  ReportField,
  ScriptStep,
  isBlankItem,
} from "../voice/script";
import { findingFieldsFor } from "./context";

export type FollowupField = "recommendation" | "priority" | "status";

export type Question =
  | { kind: "field"; key: string; text: string; step: ReportField }
  | { kind: "gate"; key: string; text: string; step: Gate }
  | { kind: "items"; key: string; text: string; sec: ItemsSection; first: boolean }
  | { kind: "followup"; key: string; text: string; itemId: string; field: FollowupField; number: number }
  /** A question the model asked about what it heard. */
  | { kind: "clarify"; key: string; text: string };

export interface Followup {
  itemId: string;
  field: FollowupField;
}

export interface GuideState {
  /** Questions passed over: skipped, or not understood twice. */
  skipped: Set<string>;
  /** Follow-ups answered. */
  answered: Set<string>;
  /** Times each question was asked. */
  asked: Map<string, number>;
  /** Findings sections the consultant has said he is done with. */
  itemsDone: Set<string>;
  /** Yes/no gates answered. */
  gates: Map<string, boolean>;
  /** Missing parts of findings just written, asked about next. */
  followups: Followup[];
  /** Whether priority has been explained once. */
  explainedPriority: boolean;
}

export function newGuideState(): GuideState {
  return { skipped: new Set(), answered: new Set(), asked: new Map(), itemsDone: new Set(), gates: new Map(), followups: [], explainedPriority: false };
}

function followupText(f: FollowupField, st: GuideState): string {
  if (f === "recommendation") return "מה ההמלצה לתיקון?";
  if (f === "status") return "האלמנט תקין, או לא תקין?";
  return st.explainedPriority ? "קדימות? אפס, אחת או שתיים." : "מה הקדימות לתיקון? אפס, אחת או שתיים. אפס היא הדחופה ביותר.";
}

function itemsText(sec: ItemsSection, first: boolean): string {
  if (first) {
    return sec.noun === "ממצא"
      ? "עכשיו הממצאים. תאר ממצא: איפה, מה הבעיה, ומה צריך לתקן. כשאין עוד, תגיד סיימתי."
      : `עכשיו ה${sec.plural}. תאר ${sec.noun}. כשאין עוד, תגיד סיימתי.`;
  }
  return `${sec.noun} נוסף? תאר אותו, או תגיד סיימתי.`;
}

/** Whether a finding still lacks the part a follow-up asks for. */
function missing(it: ChecklistItem, f: FollowupField): boolean {
  if (it.documentation) return false;
  if (f === "recommendation") return !(it.suggestedCorrection ?? "").trim();
  if (f === "priority") return it.priority === undefined;
  return false; // status: asked once, whatever the default holds
}

/** What to ask next, or null when there is nothing left to ask. */
export function nextQuestion(report: SurveyReport, steps: ScriptStep[], st: GuideState): Question | null {
  while (st.followups.length) {
    const f = st.followups[0];
    const at = report.items.findIndex((it) => it.id === f.itemId);
    const key = `followup:${f.itemId}:${f.field}`;
    if (at < 0 || st.skipped.has(key) || st.answered.has(key) || (f.field !== "status" && !missing(report.items[at], f.field))) {
      st.followups.shift();
      continue;
    }
    return { kind: "followup", key, text: followupText(f.field, st), itemId: f.itemId, field: f.field, number: at + 1 };
  }

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step.type === "field") {
      if (st.skipped.has(step.id) || step.skipIf?.(report) || step.read(report)) continue;
      return { kind: "field", key: step.id, text: step.prompt, step };
    }
    if (step.type === "gate") {
      if (step.skipIf?.(report)) continue;
      const answered = st.gates.get(step.id);
      if (answered === undefined && !st.skipped.has(step.id)) return { kind: "gate", key: step.id, text: step.prompt, step };
      if (answered !== true) {
        const to = steps.findIndex((s) => s.id === step.until);
        if (to > i) i = to - 1;
      }
      continue;
    }
    if (st.itemsDone.has(step.id)) continue;
    const first = !st.asked.has(step.id);
    return { kind: "items", key: step.id, text: itemsText(step, first), sec: step, first };
  }
  return null;
}

/** The follow-ups a finding just written needs, by what its report type prints. */
export function followupsFor(report: SurveyReport, itemId: string, statusSaid: boolean): Followup[] {
  const it = report.items.find((x) => x.id === itemId);
  if (!it || it.documentation || isBlankItem(it)) return [];
  const fields = findingFieldsFor(report.surveyType);
  const out: Followup[] = [];
  if (fields.includes("priority")) {
    if (missing(it, "recommendation")) out.push({ itemId, field: "recommendation" });
    if (missing(it, "priority")) out.push({ itemId, field: "priority" });
  }
  if (fields.includes("status") && !statusSaid) out.push({ itemId, field: "status" });
  return out;
}

// ── What an answer was ──────────────────────────────────────────────────────

const DONE_WORDS = new Set([
  "סיימתי", "סיימנו", "זהו", "זה", "הכל", "הכול", "אין", "עוד", "לא", "יותר", "סיום", "די", "מספיק", "תודה", "ממצאים",
  "אלמנטים", "מפגעים", "כרגע", "בינתיים", "נגמר", "גמרתי", "גמרנו",
]);
const DONE_CORE = new Set(["סיימתי", "סיימנו", "זהו", "אין", "לא", "סיום", "די", "מספיק", "נגמר", "גמרתי", "גמרנו"]);

/** "סיימתי", "זהו, אין עוד", "לא" — to "another finding?". */
export function isDoneWithItems(text: string): boolean {
  const words = normalizeUtterance(text).split(" ").filter(Boolean);
  return words.length > 0 && words.length <= 5 && words.some((w) => DONE_CORE.has(w)) && words.every((w) => DONE_WORDS.has(w));
}

export type AnswerKind =
  | { kind: "command"; command: VoiceCommand }
  | { kind: "done" }
  | { kind: "gate"; yes: boolean }
  | { kind: "local"; field: FollowupField; value: string }
  | { kind: "speech" };

/**
 * An answer read on the phone before anything is sent: a command, "that's
 * all", a yes/no to a gate, a priority or a status — all cheaper and surer
 * here than through the model. Anything else is speech for the model.
 */
export function classify(text: string, q: Question): AnswerKind {
  const cmd = detectCommand(text);
  // A choice or yes/no is answered with words that are also commands ("אין"):
  // there, only stopping and hearing again are commands.
  const answersWithWords = q.kind === "gate"
    || (q.kind === "field" && (q.step.input.kind === "choice" || q.step.input.kind === "yesno"))
    || (q.kind === "followup" && q.field !== "recommendation");
  if (q.kind === "items" && (isDoneWithItems(text) || cmd === "stop" || cmd === "skip")) return { kind: "done" };
  if (cmd && (!answersWithWords || cmd === "stop" || cmd === "repeat" || cmd === "help" || cmd === "wait")) {
    return { kind: "command", command: cmd };
  }
  if (q.kind === "gate") {
    const yes = parseYesNo(text);
    return yes === null ? { kind: "speech" } : { kind: "gate", yes };
  }
  if (q.kind === "followup" && q.field === "priority") {
    const p = parseChoice(text, PRIORITY_OPTIONS);
    if (p) return { kind: "local", field: "priority", value: p.value };
  }
  if (q.kind === "followup" && q.field === "status") {
    const p = parseChoice(text, ELEMENT_STATUS_OPTIONS);
    if (p) return { kind: "local", field: "status", value: p.value };
  }
  return { kind: "speech" };
}

/** A priority or status said in answer to a follow-up, written into its finding. */
export function writeLocal(report: SurveyReport, itemId: string, field: FollowupField, value: string): SurveyReport {
  return {
    ...report,
    items: report.items.map((it) => {
      if (it.id !== itemId) return it;
      if (field === "priority") return { ...it, priority: Number(value) as 0 | 1 | 2 };
      if (field === "status") return { ...it, status: value === "compliant" ? "compliant" : "non_compliant" };
      return it;
    }),
  };
}

/** What the model is told about the question this answer is for. */
export function askedContext(q: Question, noun: string): string {
  if (q.kind === "field") return `GO שאל: "${q.text}" (שדה ${q.key})`;
  if (q.kind === "followup") return `GO שאל על ${noun} ${q.number}: "${q.text}" — התשובה מעדכנת את ${noun} ${q.number}`;
  if (q.kind === "items") return `GO ביקש לתאר ${noun} חדש`;
  return `GO שאל: "${q.text}"`;
}

/** Whether the answer gave what was asked. */
export function satisfied(q: Question, before: SurveyReport, after: SurveyReport): boolean {
  if (q.kind === "field") return !!q.step.read(after);
  if (q.kind === "followup") {
    const it = after.items.find((x) => x.id === q.itemId);
    if (!it) return true;
    // A status answered in words the phone did not catch went to the model,
    // which wrote what it heard; a second asking would not do better.
    if (q.field === "status") return true;
    return !missing(it, q.field);
  }
  if (q.kind === "clarify") return true;
  if (q.kind === "items") {
    // A new finding, or more said about one already there.
    const was = new Map(before.items.map((x) => [x.id, x]));
    return after.items.some((x) => (was.get(x.id) !== x) && !isBlankItem(x));
  }
  return true;
}
