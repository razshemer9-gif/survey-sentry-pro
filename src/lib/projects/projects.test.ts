import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { sendName, sha256Plain, uuid } from "./files";
import {
  ago, categoryOf, FINAL_MOVES, leaksInternal, ownerActions, ownerRowLabel, ownerStage, ownerTurn, ROLE_LABEL, workerCanAddFiles, workerStage,
} from "./labels";
import { projectsEnabled } from "./enabled";
import type { ProjectStatus } from "./api";

describe("sha256Plain (plain-http fallback)", () => {
  it("matches node's sha256 for several lengths", () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 70_000]) {
      const data = new Uint8Array(n).map((_, i) => (i * 31 + 7) & 0xff);
      expect(sha256Plain(data)).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });
});

describe("uuid", () => {
  it("is a v4 uuid", () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("sendName", () => {
  it("puts the project code first, once, and drops path characters", () => {
    expect(sendName("EV-2026-0005", "plan.pdf")).toBe("EV-2026-0005_plan.pdf");
    expect(sendName("EV-2026-0005", "EV-2026-0005_plan.pdf")).toBe("EV-2026-0005_plan.pdf");
    expect(sendName("EV-2026-0005", "a/b:c.pdf")).toBe("EV-2026-0005_a_b_c.pdf");
  });
});

describe("owner actions", () => {
  it("only the owner's approval moves exist, and nothing after cancel", () => {
    expect(ownerActions("awaiting_signoff", null).map((a) => a.to)).toContain("approved");
    expect(ownerActions("in_work", null).map((a) => a.to)).not.toContain("approved");
    expect(ownerActions("cancelled", null)).toEqual([]);
    expect(ownerActions("on_hold", "in_review").map((a) => a.to)).toContain("in_review");
  });
  it("corrections always ask for the correction text", () => {
    // "approved" too (4g): a change after the approval reopens the project and needs a new approval.
    const all: ProjectStatus[] = ["in_review", "awaiting_signoff", "approved", "delivered", "closed"];
    for (const s of all) {
      const c = ownerActions(s, null).find((a) => a.to === "corrections");
      expect(c?.askNote).toBe(true);
    }
  });
  it("folds the list by whose move it is", () => {
    expect(ownerTurn("submitted")).toBe("mine");
    expect(ownerTurn("awaiting_signoff")).toBe("mine");
    expect(ownerTurn("in_work")).toBe("office");
    expect(ownerTurn("corrections")).toBe("office");
    expect(ownerTurn("draft")).toBe("worker");
    expect(ownerTurn("on_hold")).toBe("hold");
    expect(ownerTurn("closed")).toBe("done");
    expect(ownerTurn("cancelled")).toBe("done");
  });
  it("names the owner's move in a list row, and the round of a correction", () => {
    expect(ownerRowLabel("in_review", 2)).toBe("לבדוק גרסה");
    expect(ownerRowLabel("corrections", 3)).toBe("בתיקון · סבב 3");
    expect(ownerRowLabel("cancelled", 0)).toBe("בוטל");
  });
  it("places a status on the line of stages; a hold stays where it was", () => {
    expect(ownerStage("submitted", null)).toEqual({ at: 0, done: false });
    expect(ownerStage("in_review", null)).toEqual({ at: 2, done: false });
    expect(ownerStage("on_hold", "in_work")).toEqual({ at: 1, done: false });
    expect(ownerStage("closed", null)).toEqual({ at: 4, done: true });
    expect(ownerStage("cancelled", null).at).toBe(-1);
  });
  it("a worker's stage comes from the label the database gave him", () => {
    expect(workerStage("טיוטה").at).toBe(0);
    expect(workerStage("יש שאלות אליך").at).toBe(1);
    expect(workerStage("בבדיקה מקצועית").at).toBe(2);
    expect(workerStage("נמסר")).toEqual({ at: 3, done: true });
    expect(workerStage(null).at).toBe(-1);
  });
  it("says how long ago in a few words", () => {
    const now = new Date("2026-12-16T12:00:00Z").getTime();
    expect(ago("2026-12-16T11:55:00Z", now)).toBe("לפני 5 דק'");
    expect(ago("2026-12-16T09:00:00Z", now)).toBe("לפני 3 שע'");
    expect(ago("2026-12-15T10:00:00Z", now)).toBe("אתמול");
    expect(ago(null, now)).toBe("");
  });
});

describe("worker rules", () => {
  it("files only while the project is open for input (same as the database)", () => {
    expect(workerCanAddFiles("draft")).toBe(true);
    expect(workerCanAddFiles("waiting_answers")).toBe(true);
    expect(workerCanAddFiles("in_work")).toBe(false);
  });
  it("catches internal words like the database does", () => {
    expect(leaksInternal("נא לבדוק עם Claude")).toBe(true);
    expect(leaksInternal("לפי הסקיל")).toBe(true);
    expect(leaksInternal("C:\\CAD-Sandbox\\x")).toBe(true);
    expect(leaksInternal("מה רוחב השער הראשי?")).toBe(false);
    expect(leaksInternal("כמה מאבטחים?")).toBe(false);
  });
});

describe("projectsEnabled", () => {
  it("is off in unit tests (no flag set)", () => {
    expect(projectsEnabled()).toBe(false);
  });
});

describe("stage 4e file roles", () => {
  it("keeps a previous plan apart from the base (never marked on, never a parent)", () => {
    expect(categoryOf("previous_plan")).toBe("previous");
    expect(categoryOf("base")).toBe("base");
  });
  it("keeps answer files apart from the drawing instructions", () => {
    expect(categoryOf("answer_attachment")).toBe("answer");
    expect(categoryOf("markup_png")).toBe("instructions");
  });
  it("has a Hebrew label for every new role", () => {
    expect(ROLE_LABEL.previous_plan).toBe("תוכנית קודמת");
    expect(ROLE_LABEL.answer_attachment).toBe("קובץ לתשובה");
  });
});

describe("draft with questions (5a)", () => {
  it("in review the owner can continue with the answers", () => {
    expect(ownerActions("in_review", null).map((a) => a.to)).toContain("ready_for_work");
  });
  it("the final moves are the ones a blocker stops", () => {
    expect(FINAL_MOVES).toEqual(["final_requested", "approved"]);
  });
});
