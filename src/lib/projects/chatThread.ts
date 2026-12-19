/**
 * The chat's thread: everything that came into one project, in the order it came. Notes, the office's
 * questions and their answers, files, and (for the owner) the moves between statuses.
 *
 * A note written in the chat carries, in its payload, what the system wrote into the form from it, so
 * both sides read the same thing later: the words, and what became of them.
 */
import type { ProjectEvent, ProjectFile, ProjectMessage } from "./api";
import type { Change } from "./intake";
import { OWNER_STATUS } from "./labels";

/**
 * What became of a chat note:
 * written = its facts are in the form; none = it held nothing for the form; off = the understanding
 * service did not answer; failed = understood, but the form refused the write.
 */
export type IntakeState = "written" | "none" | "off" | "failed";

export interface StoredIntake {
  state: IntakeState;
  changes: Pick<Change, "label" | "value" | "was">[];
  ask: string[];
}

export function storeIntake(state: IntakeState, changes: Change[], ask: string[]): Record<string, unknown> {
  return {
    intake: {
      v: 1, state,
      changes: changes.map((c) => ({ label: c.label, value: c.value, ...(c.was ? { was: c.was } : {}) })),
      ask,
    },
  };
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The stored result of a note, or null when the note is a plain one (or its payload is not ours). */
export function readIntake(payload: Record<string, unknown> | null | undefined): StoredIntake | null {
  const raw = payload?.intake;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const state = (["written", "none", "off", "failed"] as const).find((s) => s === r.state);
  if (!state) return null;
  const changes: StoredIntake["changes"] = [];
  for (const x of Array.isArray(r.changes) ? r.changes.slice(0, 40) : []) {
    if (!x || typeof x !== "object") continue;
    const c = x as Record<string, unknown>;
    const label = str(c.label, 80);
    const value = str(c.value, 300);
    const was = str(c.was, 300);
    if (label && value) changes.push({ label, value, ...(was ? { was } : {}) });
  }
  const ask = (Array.isArray(r.ask) ? r.ask : []).map((q) => str(q, 200)).filter((q): q is string => !!q).slice(0, 3);
  return { state, changes, ask };
}

export type ThreadItem =
  | { kind: "note"; id: string; at: string; mine: boolean; body: string; intake: StoredIntake | null; undone: boolean }
  | { kind: "undo"; id: string; at: string }
  | { kind: "question"; id: string; at: string; body: string; open: boolean }
  | { kind: "answer"; id: string; at: string; mine: boolean; body: string }
  | { kind: "files"; id: string; at: string; mine: boolean; files: ProjectFile[] }
  | { kind: "status"; id: string; at: string; text: string };

/** Files that are the system's own bookkeeping, not something a person sent. */
const HIDDEN_ROLES = new Set(["markup_json"]);
/** Files sent together show as one group. */
const TOGETHER_MS = 3 * 60 * 1000;

export function threadOf(args: {
  messages: ProjectMessage[];
  files: ProjectFile[];
  events: ProjectEvent[];
  userId: string | null | undefined;
  isOwner: boolean;
}): ThreadItem[] {
  const { messages, files, events, userId, isOwner } = args;
  const items: ThreadItem[] = [];

  const undone = new Set<string>();
  for (const m of messages) {
    const target = m.kind === "note" ? m.payload?.undo_of : null;
    if (typeof target === "string") undone.add(target);
  }

  // The questions this reader sees: the owner his own, a worker those sent to him (as MessagesSection does).
  const visible = new Set<string>();
  for (const m of messages) {
    if (m.kind === "question" && m.status !== "withdrawn" && (isOwner ? !m.parent_id : m.audience === "worker")) visible.add(m.id);
  }

  for (const m of messages) {
    if (m.kind === "note" && m.audience === "worker") {
      if (typeof m.payload?.undo_of === "string") items.push({ kind: "undo", id: m.id, at: m.created_at });
      else items.push({
        kind: "note", id: m.id, at: m.created_at, mine: !!userId && m.author === userId, body: m.body,
        intake: readIntake(m.payload), undone: undone.has(m.id),
      });
    } else if (m.kind === "question" && visible.has(m.id)) {
      const open = m.status === "open";
      items.push({ kind: "question", id: m.id, at: m.created_at, body: m.body, open });
    } else if (m.kind === "answer" && m.parent_id && visible.has(m.parent_id) && m.body.trim()) {
      items.push({ kind: "answer", id: m.id, at: m.created_at, mine: !!userId && m.author === userId, body: m.body });
    }
  }

  const shown = files.filter((f) => !HIDDEN_ROLES.has(f.role)).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  let group: Extract<ThreadItem, { kind: "files" }> | null = null;
  for (const f of shown) {
    const mine = !!userId && f.uploaded_by === userId;
    const last = group?.files[group.files.length - 1];
    if (group && last && group.mine === mine && last.uploaded_by === f.uploaded_by && Date.parse(f.created_at) - Date.parse(last.created_at) <= TOGETHER_MS) {
      group.files.push(f);
    } else {
      group = { kind: "files", id: `f:${f.id}`, at: f.created_at, mine, files: [f] };
      items.push(group);
    }
  }

  // The owner alone reads the full status; a worker's words come from the database, one label at a time.
  if (isOwner) {
    for (const e of events) {
      if (e.event_type !== "status" || !e.to_status) continue;
      const text = OWNER_STATUS[e.to_status as keyof typeof OWNER_STATUS];
      if (text) items.push({ kind: "status", id: `e:${e.id}`, at: e.at, text });
    }
  }

  // Stable: what came at the same moment keeps the order above (a note before its files).
  return items.map((item, i) => ({ item, i })).sort((a, b) => Date.parse(a.item.at) - Date.parse(b.item.at) || a.i - b.i).map((x) => x.item);
}

/** "היום", "אתמול", or the date: the line between two days in the thread. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return "היום";
  if (diff === 1) return "אתמול";
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}

export function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
