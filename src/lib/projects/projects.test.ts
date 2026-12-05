import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { sendName, sha256Plain, uuid } from "./files";
import { categoryOf, FINAL_MOVES, leaksInternal, matchesFilter, ownerActions, ROLE_LABEL, workerCanAddFiles } from "./labels";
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
  it("filters", () => {
    expect(matchesFilter("submitted", "attention")).toBe(true);
    expect(matchesFilter("in_work", "attention")).toBe(false);
    expect(matchesFilter("closed", "done")).toBe(true);
    expect(matchesFilter("closed", "active")).toBe(false);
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
