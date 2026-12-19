import { describe, expect, it } from "vitest";
import type { ProjectEvent, ProjectFile, ProjectMessage } from "./api";
import { clock, dayLabel, readIntake, storeIntake, threadOf } from "./chatThread";

const msg = (over: Partial<ProjectMessage>): ProjectMessage => ({
  id: "m1", project_id: "p", round_no: null, kind: "note", audience: "worker", parent_id: null, ref_code: null,
  body: "שלום", blocking: false, answer_type: null, payload: null, status: "open", author: "me", created_at: "2026-12-19T10:00:00Z",
  ...over,
});

const file = (over: Partial<ProjectFile>): ProjectFile => ({
  id: "f1", project_id: "p", round_no: null, role: "site_photo", parent_file_id: null, markup_version: null,
  original_name: "a.jpg", mime_type: "image/jpeg", size_bytes: 10, sha256: null, transfer_state: "declared",
  storage_path: null, uploaded_by: "me", note: null, created_at: "2026-12-19T10:05:00Z",
  ...over,
} as ProjectFile);

const event = (over: Partial<ProjectEvent>): ProjectEvent => ({
  id: 1, project_id: "p", actor: "me", event_type: "status", from_status: "draft", to_status: "submitted", at: "2026-12-19T11:00:00Z",
  ...over,
} as ProjectEvent);

describe("what a note carries", () => {
  it("keeps what was written, and reads it back", () => {
    const payload = storeIntake("written", [{ key: "exits", label: "יציאות", value: "6", was: "4" }], ["זו הבמה?"]);
    expect(readIntake(payload)).toEqual({ state: "written", changes: [{ label: "יציאות", value: "6", was: "4" }], ask: ["זו הבמה?"] });
  });

  it("reads a plain note, or a payload that is not ours, as nothing", () => {
    expect(readIntake(null)).toBeNull();
    expect(readIntake({ other: 1 })).toBeNull();
    expect(readIntake({ intake: { state: "magic" } })).toBeNull();
    expect(readIntake({ intake: { state: "written", changes: [{ label: "", value: "x" }, "junk", { label: "א", value: "ב" }], ask: "no" } }))
      .toEqual({ state: "written", changes: [{ label: "א", value: "ב" }], ask: [] });
  });
});

describe("threadOf", () => {
  it("puts notes, files and questions in the order they came", () => {
    const t = threadOf({
      userId: "me", isOwner: false, events: [],
      messages: [
        msg({ id: "n1", created_at: "2026-12-19T10:00:00Z" }),
        msg({ id: "q1", kind: "question", author: "office", body: "כמה יציאות?", created_at: "2026-12-19T12:00:00Z" }),
        msg({ id: "a1", kind: "answer", parent_id: "q1", body: "4", created_at: "2026-12-19T12:30:00Z" }),
      ],
      files: [file({ id: "f1", created_at: "2026-12-19T10:05:00Z" })],
    });
    expect(t.map((x) => `${x.kind}:${x.id}`)).toEqual(["note:n1", "files:f:f1", "question:q1", "answer:a1"]);
    expect(t[0]).toMatchObject({ mine: true, intake: null, undone: false });
    expect(t[2]).toMatchObject({ open: true });
  });

  it("groups files sent together and hides the system's own", () => {
    const t = threadOf({
      userId: "me", isOwner: false, events: [], messages: [],
      files: [
        file({ id: "a", created_at: "2026-12-19T10:00:00Z" }),
        file({ id: "b", created_at: "2026-12-19T10:01:00Z" }),
        file({ id: "j", role: "markup_json", created_at: "2026-12-19T10:01:30Z" }),
        file({ id: "c", created_at: "2026-12-19T10:30:00Z" }),
        file({ id: "d", uploaded_by: "office", created_at: "2026-12-19T10:30:30Z" }),
      ],
    });
    expect(t.map((x) => (x.kind === "files" ? x.files.map((f) => f.id).join("+") : x.kind))).toEqual(["a+b", "c", "d"]);
    expect(t[2]).toMatchObject({ mine: false });
  });

  it("marks a note whose update was taken back, and shows the taking back as a line", () => {
    const t = threadOf({
      userId: "me", isOwner: true, events: [], files: [],
      messages: [
        msg({ id: "n1", payload: storeIntake("written", [{ key: "exits", label: "יציאות", value: "6" }], []) }),
        msg({ id: "n2", body: "בוטל", payload: { undo_of: "n1" }, created_at: "2026-12-19T10:02:00Z" }),
      ],
    });
    expect(t.map((x) => x.kind)).toEqual(["note", "undo"]);
    expect(t[0]).toMatchObject({ undone: true });
  });

  it("shows the moves between statuses to the owner only", () => {
    const args = { userId: "me", messages: [], files: [], events: [event({}), event({ id: 2, event_type: "message", to_status: null })] };
    expect(threadOf({ ...args, isOwner: true }).map((x) => (x.kind === "status" ? x.text : x.kind))).toEqual(["ממתין לאישור התחלה"]);
    expect(threadOf({ ...args, isOwner: false })).toEqual([]);
  });

  it("shows a worker only the questions sent to him, and the owner his own", () => {
    const messages = [
      msg({ id: "q1", kind: "question", audience: "owner", author: "office" }),
      msg({ id: "q2", kind: "question", audience: "worker", parent_id: "q1", author: "owner", created_at: "2026-12-19T10:10:00Z" }),
      msg({ id: "q3", kind: "question", audience: "worker", status: "withdrawn", author: "office" }),
      msg({ id: "x", kind: "note", audience: "owner", body: "פנימי" }),
    ];
    expect(threadOf({ userId: "w", isOwner: false, events: [], files: [], messages }).map((x) => x.id)).toEqual(["q2"]);
    expect(threadOf({ userId: "o", isOwner: true, events: [], files: [], messages }).map((x) => x.id)).toEqual(["q1"]);
  });
});

describe("days and hours", () => {
  it("names today and yesterday, and dates the rest", () => {
    const now = new Date(2026, 11, 19, 15, 0);
    expect(dayLabel(new Date(2026, 11, 19, 8, 0).toISOString(), now)).toBe("היום");
    expect(dayLabel(new Date(2026, 11, 18, 23, 0).toISOString(), now)).toBe("אתמול");
    expect(dayLabel(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toBe("2.12.2026");
    expect(clock(new Date(2026, 11, 19, 8, 5).toISOString())).toBe("08:05");
  });
});
