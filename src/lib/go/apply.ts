// From the model's answer to the report: first into proposals the consultant
// reads, edits and approves, then — only on approval — into the report.
//
// Applying is safe to repeat. A new finding gets an id derived from the draft
// and its place in it, so approving twice (a double tap, a retry after the
// phone froze) finds it already there instead of adding it again; text added
// to an existing finding is not added a second time either.

import { v5 as uuidv5 } from "uuid";
import type { ChecklistItem, SurveyReport } from "../types";
import type { ChoiceOption } from "../voice/hebrew";
import { FieldValue, isBlankItem } from "../voice/script";
import { findingFieldsFor, itemsSectionFor, reportFieldSteps } from "./context";
import type { FindingField, GoFinding, GoResult } from "./context";

const NAMESPACE = "3f1c2a8e-6b4d-4f6a-9c1e-5a7d2b9e0c41";

/** The id a draft's n-th new finding gets — the same every time it is applied. */
export function findingId(draftId: string, index: number): string {
  return uuidv5(`${draftId}:${index}`, NAMESPACE);
}

export interface FindingValues {
  location: string;
  title: string;
  description: string;
  risk: string;
  recommendation: string;
  priority: "" | "0" | "1" | "2";
  status: "" | "compliant" | "non_compliant";
  cost: string;
  documentation: boolean;
}

export interface ProposedFinding {
  key: string;
  op: "add" | "update";
  /** Update: the finding's id, fixed when the proposal was made. */
  targetId?: string;
  /** Update: its number then, for the screen. */
  targetNumber?: number;
  replaceText: boolean;
  include: boolean;
  values: FindingValues;
}

export interface ProposedField {
  key: string;
  label: string;
  kind: string;
  options?: string[];
  /** As the screen shows it: a choice's label, "כן"/"לא", a date as YYYY-MM-DD. */
  value: string;
  /** What the field holds now, so a change to a filled field is visible as one. */
  current?: string;
  include: boolean;
}

export interface Proposals {
  findings: ProposedFinding[];
  fields: ProposedField[];
  questions: string[];
  unplaced: string | null;
}

const s = (v: string | null | undefined) => (v ?? "").trim();

function valuesOf(f: GoFinding): FindingValues {
  return {
    location: s(f.location),
    title: s(f.title),
    description: s(f.description),
    risk: s(f.risk),
    recommendation: s(f.recommendation),
    priority: f.priority === null ? "" : (String(f.priority) as FindingValues["priority"]),
    status: f.status ?? "",
    cost: f.cost ? String(f.cost) : "",
    documentation: f.documentation,
  };
}

export function toProposals(result: GoResult, report: SurveyReport): Proposals {
  const findings: ProposedFinding[] = result.findings.map((f, i) => {
    const target = f.op === "update" && f.target ? report.items[f.target - 1] : undefined;
    const update = !!target && !isBlankItem(target);
    return {
      key: `f${i}`,
      op: update ? "update" : "add",
      targetId: update ? target!.id : undefined,
      targetNumber: update ? f.target! : undefined,
      replaceText: update && f.replaceText,
      include: true,
      values: valuesOf(f),
    };
  });
  const steps = reportFieldSteps(report);
  const fields: ProposedField[] = result.fields.flatMap((v) => {
    const step = steps.find((x) => x.id === v.key);
    if (!step) return [];
    const current = step.read(report);
    if (current && current === v.value) return [];
    return [{
      key: step.id,
      label: step.label,
      kind: step.input.kind,
      options: step.input.kind === "choice" ? step.input.options.map((o) => o.label) : undefined,
      value: v.value,
      current,
      include: true,
    }];
  });
  return { findings, fields, questions: result.questions, unplaced: result.unplaced };
}

// ── Writing a finding ───────────────────────────────────────────────────────

const sentence = (t: string) => (/[.!?:]$/.test(t) ? t : `${t}.`);

/**
 * The description as the report prints it: where, what, the risk — and, for
 * a report type with no separate field for the fix, the fix too.
 */
export function composeNotes(v: FindingValues, fields: FindingField[]): string {
  const has = (f: FindingField) => fields.includes(f);
  const lines: string[] = [];
  if (has("location") && v.location) lines.push(`מיקום: ${sentence(v.location)}`);
  if (has("description") && v.description) lines.push(sentence(v.description));
  if (has("risk") && v.risk) lines.push(`סיכון: ${sentence(v.risk)}`);
  if (has("recommendation") && v.recommendation && !hasCorrectionField(fields)) lines.push(`המלצה: ${sentence(v.recommendation)}`);
  return lines.join("\n");
}

/** Types whose findings carry the fix in its own field (suggestedCorrection). */
function hasCorrectionField(fields: FindingField[]): boolean {
  return fields.includes("priority");
}

/** Old text and new: the new added on its own line, unless it is already there. */
function merge(old: string | undefined, add: string, replace: boolean): string {
  const prev = (old ?? "").trim();
  if (!add) return prev;
  if (replace || !prev) return add;
  if (prev.includes(add)) return prev;
  return `${prev}\n${add}`;
}

function patchFinding(it: ChecklistItem, v: FindingValues, fields: FindingField[], replace: boolean): ChecklistItem {
  const has = (f: FindingField) => fields.includes(f);
  const next: ChecklistItem = { ...it };
  if (has("title") && v.title && !v.documentation) {
    next.title = replace || !it.title || it.title === "ממצא חדש" ? v.title : it.title;
  }
  const notes = composeNotes(v, fields);
  if (notes) next.fieldNotes = merge(it.fieldNotes, notes, replace);
  if (hasCorrectionField(fields) && v.recommendation) {
    next.suggestedCorrection = merge(it.suggestedCorrection, sentence(v.recommendation), replace);
  }
  if (has("priority") && v.priority !== "") next.priority = Number(v.priority) as 0 | 1 | 2;
  if (has("status") && v.status) next.status = v.status;
  if (has("cost") && v.cost) {
    const n = Math.max(0, Math.round(Number(v.cost) || 0));
    if (n > 0) {
      next.estimatedCost = n;
      next.includeInCost = true;
    }
  }
  if (has("documentation") && v.documentation) {
    next.documentation = true;
    next.includeInCost = false;
    next.priority = undefined;
  }
  return next;
}

// ── Writing a report field ──────────────────────────────────────────────────

/** The screen's value in the form the field's own write expects. Null when it does not fit. */
export function fieldValueFor(kind: string, options: ChoiceOption[] | undefined, value: string): FieldValue | null {
  const v = value.trim();
  if (!v) return null;
  switch (kind) {
    case "choice":
      return options?.find((o) => o.label === v || o.value === v)?.value ?? null;
    case "yesno":
      return v === "כן" ? true : v === "לא" ? false : null;
    case "number": {
      const n = Number(v.replace(/[,\s₪]/g, ""));
      return Number.isFinite(n) ? n : null;
    }
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    case "datetime":
      return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v) ? v : null;
    default:
      return v;
  }
}

export interface ApplyOutcome {
  report: SurveyReport;
  added: number;
  updated: number;
  fields: number;
}

/** The approved proposals written into the report. Approving the same draft again changes nothing. */
export function applyProposals(report: SurveyReport, p: Proposals, draftId: string): ApplyOutcome {
  const fields = findingFieldsFor(report.surveyType);
  const sec = itemsSectionFor(report.surveyType);
  let items = [...report.items];
  let added = 0;
  let updated = 0;

  p.findings.forEach((f, i) => {
    if (!f.include) return;
    const at = f.op === "update" && f.targetId ? items.findIndex((it) => it.id === f.targetId) : -1;
    if (at >= 0) {
      items[at] = patchFinding(items[at], f.values, fields, f.replaceText);
      // A finding of an accessibility survey that was still switched off:
      // something approved into it is something that belongs in the report.
      if (items[at].included === false) items[at] = { ...items[at], included: true };
      updated++;
      return;
    }
    // A new one — or an update whose finding has since been deleted.
    const id = findingId(draftId, i);
    if (items.some((it) => it.id === id)) return;
    const blankBase = sec?.blank() ?? { title: "", status: "non_compliant" as const, notes: "", estimatedCost: 0 };
    const item = patchFinding({ id, ...blankBase }, f.values, fields, true);
    // The empty finding a new report opens on is replaced, not left above.
    const blank = items.findIndex(isBlankItem);
    if (blank >= 0) items[blank] = item;
    else items = [...items, item];
    added++;
  });

  let next: SurveyReport = { ...report, items };
  let fieldCount = 0;
  const steps = reportFieldSteps(report);
  for (const f of p.fields) {
    if (!f.include) continue;
    const step = steps.find((x) => x.id === f.key);
    if (!step) continue;
    const options = step.input.kind === "choice" ? step.input.options : undefined;
    const value = fieldValueFor(step.input.kind, options, f.value);
    if (value === null) continue;
    next = step.write(next, value);
    fieldCount++;
  }
  return { report: next, added, updated, fields: fieldCount };
}

/** Anything the consultant would be approving. */
export function hasProposals(p: Proposals | undefined): boolean {
  return !!p && (p.findings.length > 0 || p.fields.length > 0);
}

// ── Taking it back ──────────────────────────────────────────────────────────

/**
 * What GO changed between two versions of the report, as a function that
 * puts it back: new findings removed, changed ones restored, report fields
 * returned to what they held. Applied to the report as it is later, so
 * anything typed meanwhile elsewhere stays.
 */
export function makeUndo(before: SurveyReport, after: SurveyReport): (r: SurveyReport) => SurveyReport {
  const beforeById = new Map(before.items.map((it) => [it.id, it]));
  const afterIds = new Set(after.items.map((it) => it.id));
  const added = after.items.filter((it) => !beforeById.has(it.id)).map((it) => it.id);
  const changed = after.items.filter((it) => beforeById.has(it.id) && beforeById.get(it.id) !== it).map((it) => it.id);
  // A blank finding GO replaced comes back where it was.
  const replaced = before.items.filter((it) => !afterIds.has(it.id));
  const keys = (Object.keys({ ...before, ...after }) as (keyof SurveyReport)[])
    .filter((k) => k !== "items" && k !== "updatedAt" && before[k] !== after[k]);

  return (r) => {
    let items = r.items.filter((it) => !added.includes(it.id)).map((it) => (changed.includes(it.id) ? beforeById.get(it.id)! : it));
    for (const it of replaced) {
      if (items.some((x) => x.id === it.id)) continue;
      const at = before.items.findIndex((x) => x.id === it.id);
      items = [...items.slice(0, at), it, ...items.slice(at)];
    }
    const next: SurveyReport = { ...r, items };
    for (const k of keys) (next as unknown as Record<string, unknown>)[k] = before[k];
    return next;
  };
}

/** One line on what a piece added, for the bar under the editor. */
export function describeOutcome(p: Proposals, noun: string): string {
  const parts: string[] = [];
  for (const f of p.findings) {
    if (!f.include) continue;
    const what = f.values.title || f.values.location || f.values.description.slice(0, 40);
    parts.push(f.op === "update" ? `עודכן ${noun} ${f.targetNumber}${what ? `: ${what}` : ""}` : `${noun} חדש${what ? `: ${what}` : ""}`);
  }
  for (const f of p.fields) if (f.include) parts.push(`${f.label}: ${f.value}`);
  return parts.join(" · ");
}
