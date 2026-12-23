/**
 * Which drawing computer has a project, on the owner's side of it (22.12.2026, migration 22): the computer, a wait
 * for a computer that is not available with the time, and the owner's move to the other computer.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BridgeStatus, Project } from "@/lib/projects/api";

const api = vi.hoisted(() => ({
  bridgeStatus: vi.fn(async (): Promise<unknown> => ({ on: true, changed_at: null, seen_at: null })),
  setProjectComputer: vi.fn(async () => undefined),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from "sonner";
import {
  checkedInRecently, conflictText, drawnWhere, fromComputer, inComputer, markedText, moveAsk, NO_MOVE_WHILE_DRAWN, pickNote, ProjectComputer,
  projectComputerView, toComputer, waitingFor, waitSince,
} from "./ProjectComputer";

const NOW = Date.parse("2026-12-23T20:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
const project = (status: Project["status"] = "in_work") => ({ id: "p1", code: "EV-2026-0042", status } as unknown as Project);
const status = (over: Partial<BridgeStatus> = {}): BridgeStatus => ({
  on: true, changed_at: null, seen_at: ago(0), computer: null,
  computers: [{ name: "PC", seen_at: ago(1), state: "ready" }, { name: "Mac", seen_at: ago(1), state: "ready" }],
  claims: [{ code: "EV-2026-0042", computer: "PC", claimed_at: ago(30), by_owner: false }],
  ...over,
});

const show = (p = project()) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ProjectComputer project={p} /></QueryClientProvider>);
};

describe("which computer has the project (what the card says)", () => {
  it("joins the Hebrew prefix to the computer's name", () => {
    expect(inComputer("PC")).toBe("במחשב המשרד");
    expect(inComputer("Mac")).toBe("ב-MacBook");
    expect(toComputer("Mac")).toBe("ל-MacBook");
    expect(toComputer("PC")).toBe("למחשב המשרד");
  });

  it("shows nothing on a database without migration 22, and nothing on a closed project", () => {
    expect(projectComputerView({ on: true, changed_at: null, seen_at: null }, project(), NOW)).toBeNull();
    expect(projectComputerView(status(), project("closed"), NOW)).toBeNull();
    expect(projectComputerView(status(), project("cancelled"), NOW)).toBeNull();
  });

  it("a ready computer: no wait; the other computer is offered for the move", () => {
    // 23.12 round 2: not in work (in work with a computer that checked in lately = being drawn, no move).
    const v = projectComputerView(status(), project("corrections"), NOW)!;
    expect(v.claim?.computer).toBe("PC");
    expect(v.waiting).toBeNull();
    expect(v.moveTo).toEqual(["Mac"]);
  });

  it("a silent computer: waits since its last check-in, or since the claim when that came later", () => {
    const silent = [{ name: "Mac", seen_at: ago(90), state: "ready" }];
    expect(waitingFor("Mac", ago(120), silent, NOW)).toMatchObject({ computer: "Mac", since: ago(90) });
    expect(waitingFor("Mac", ago(10), silent, NOW)).toMatchObject({ since: ago(10) });
    // 23.12: the app cannot know that a silent computer is off or not connected; it says there is no report since.
    expect(waitingFor("Mac", ago(10), silent, NOW)?.why).toMatch(/^אין דיווח מהמחשב מאז /);
    expect(waitingFor("Mac", ago(10), silent, NOW)?.why).not.toMatch(/לא מחובר|כבוי/);
  });

  it("a computer that holds its work: waits, with no time (the database keeps none)", () => {
    const held = [{ name: "Mac", seen_at: ago(1), state: "held: AutoCAD in use" }];
    expect(waitingFor("Mac", ago(30), held, NOW)).toEqual({ computer: "Mac", since: null, why: "לא לוקח עבודות עכשיו" });
  });

  it("a computer that never checked in: waits since the claim", () => {
    expect(waitingFor("Mac", ago(30), [], NOW)).toEqual({ computer: "Mac", since: ago(30), why: "המחשב עוד לא דיווח" });
  });

  it("no wait is shown while the move is the owner's (in review)", () => {
    const st = status({ computers: [{ name: "PC", seen_at: ago(300), state: "ready" }] });
    expect(projectComputerView(st, project("in_review"), NOW)?.waiting).toBeNull();
    expect(projectComputerView(st, project("in_review"), NOW)?.noReport).toBeNull();
    expect(projectComputerView(st, project("corrections"), NOW)?.waiting?.computer).toBe("PC");
    // 23.12: in work, a silent computer is "no report since", not a wait.
    expect(projectComputerView(st, project("in_work"), NOW)?.noReport?.computer).toBe("PC");
    expect(projectComputerView(st, project("in_work"), NOW)?.waiting).toBeNull();
  });

  it("a draft that no computer has is not shown", () => {
    expect(projectComputerView(status({ claims: [] }), project("draft"), NOW)).toBeNull();
  });

  it("a forced computer that is not the project's: said as a conflict", () => {
    expect(projectComputerView(status({ computer: "Mac" }), project(), NOW)?.conflict).toBe(true);
    expect(projectComputerView(status({ computer: "pc" }), project(), NOW)?.conflict).toBe(false);
  });
});

describe("the card on the owner's project", () => {
  beforeEach(() => { api.setProjectComputer.mockClear(); });

  it("says which computer has it and that it waits for a silent one, with the time", async () => {
    const t = new Date(Date.now() - 45 * 60000).toISOString();
    api.bridgeStatus.mockResolvedValueOnce(status({
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "ready" }, { name: "Mac", seen_at: t, state: "ready" }],
      claims: [{ code: "EV-2026-0042", computer: "Mac", claimed_at: new Date(Date.now() - 120 * 60000).toISOString(), by_owner: false }],
    }));
    show(project("corrections"));
    expect(await screen.findByText("הפרויקט ב-MacBook")).toBeTruthy();
    const wait = screen.getByRole("status");
    // 23.12 round 2: the wait began at its last check-in, so the time is said once, in the reason.
    expect(wait.textContent).toMatch(/^ממתין ל-MacBookאין דיווח מהמחשב מאז /);
    expect(wait.textContent).not.toMatch(/לא מחובר/);
  });

  it("moves the project to the other computer after a confirm", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "ready" }],
    }));
    show(project("corrections"));
    fireEvent.click(await screen.findByRole("button", { name: "העברה ל-MacBook" }));
    await waitFor(() => expect(api.setProjectComputer).toHaveBeenCalledWith("EV-2026-0042", "Mac"));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/נשארת במחשב המשרד/));
  });

  it("does not move it when the confirm is cancelled", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "ready" }],
    }));
    show(project("corrections"));
    fireEvent.click(await screen.findByRole("button", { name: "העברה ל-MacBook" }));
    expect(api.setProjectComputer).not.toHaveBeenCalled();
  });

  it("shows nothing on a database without migration 22", async () => {
    api.bridgeStatus.mockResolvedValue({ on: true, changed_at: null, seen_at: null });
    const { container } = show();
    await waitFor(() => expect(api.bridgeStatus).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});

/**
 * What the database does (migration 22), as a model: claim_project(code, computer) gives the project to that computer
 * only when no other computer is picked AND no other computer has it. After set_project_computer(code, n) it has n.
 */
const takes = (pick: string | null, has: string | null, computer: string) =>
  (!pick || same(pick, computer)) && (!has || same(has, computer));
const someoneTakes = (pick: string | null, has: string | null) => ["PC", "Mac"].some((c) => takes(pick, has, c));
function same(a: string | null, b: string | null) { return !!a && !!b && a.toLowerCase() === b.toLowerCase(); }

const PICKS = [null, "PC", "Mac"] as const;
const HAS = [null, "PC", "Mac"] as const;

describe("23.12: no button leads to a project that no computer takes (QA finding 3)", () => {
  for (const pick of PICKS) {
    for (const has of HAS) {
      it(`pick ${pick ?? "automatic"}, project on ${has ?? "no computer"}`, () => {
        const st = status({ computer: pick, claims: has ? [{ code: "EV-2026-0042", computer: has, claimed_at: ago(30), by_owner: false }] : [] });
        const v = projectComputerView(st, project("ready_for_work"), NOW)!;
        for (const n of v.moveTo) expect(someoneTakes(pick, n), `move to ${n}`).toBe(true);
        // A move that only repeats where it is, or that the pick would take anyway, is not offered either.
        for (const n of v.moveTo) expect(same(n, has)).toBe(false);
        if (pick && !has) expect(v.moveTo).toEqual([]);
        if (pick && has && same(pick, has)) expect(v.moveTo).toEqual([]);
        if (pick && has && !same(pick, has)) expect(v.moveTo).toEqual([pick]);   // a move to the picked one undoes the conflict
        if (!pick) expect(v.moveTo).toEqual(["PC", "Mac"].filter((n) => !same(n, has)));
      });
    }
  }

  it("the pick is said, and where to change it, instead of a move that leads nowhere", () => {
    const v = projectComputerView(status({ computer: "Mac" }), project(), NOW)!;   // on PC, Mac picked: a conflict
    expect(v.conflict).toBe(true);
    // 23.12 round 2: shorter, and it does not repeat the header ("הפרויקט במחשב המשרד").
    expect(conflictText("Mac", true)).toBe(
      'נבחר "רק MacBook", לכן אף מחשב לא ייקח את הפרויקט. אפשר להעביר אותו ל-MacBook, או לשנות את "משרטט ב:".');
    expect(conflictText("Mac", false)).toBe(
      'נבחר "רק MacBook", לכן אף מחשב לא ייקח את הפרויקט. אפשר לשנות את "משרטט ב:" בתחתית רשימת הפרויקטים.');
    // 23.12 round 2: only the choice and where to change it; never that the picked computer draws now.
    // 23.12 round 3: shorter, no 'ב"משרטט ב:"'.
    expect(pickNote("PC")).toBe("בתחתית רשימת הפרויקטים נבחר לשרטט רק במחשב המשרד. כדי לתת את הפרויקט למחשב השני, קודם משנים שם.");
  });
});

describe("23.12: the card's buttons and confirm texts, in every pick and claim (QA finding 3)", () => {
  beforeEach(() => { api.setProjectComputer.mockClear(); vi.mocked(toast.success).mockClear(); });

  for (const pick of PICKS) {
    for (const has of HAS) {
      it(`pick ${pick ?? "automatic"}, project on ${has ?? "no computer"}`, async () => {
        const now = new Date().toISOString();
        const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
        api.bridgeStatus.mockResolvedValue(status({
          computer: pick,
          computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "ready" }],
          claims: has ? [{ code: "EV-2026-0042", computer: has, claimed_at: now, by_owner: false }] : [],
        }));
        const { container } = show(project("ready_for_work"));
        await screen.findByRole("group", { name: "מחשב השרטוט" });
        const buttons = screen.queryAllByRole("button");
        for (const b of buttons) {
          const target = /MacBook/.test(b.textContent ?? "") ? "Mac" : "PC";
          expect(someoneTakes(pick, target), b.textContent ?? "").toBe(true);
          confirm.mockClear();
          fireEvent.click(b);
          const ask = String(confirm.mock.calls[0]?.[0] ?? "");
          if (has) expect(ask).toBe(`להעביר את הפרויקט ${toComputer(target)}?\n\nתיקיית העבודה שלו נשארת ${inComputer(has)} עד שהתיקיות יסונכרנו.`);
          else expect(ask).toBe(`לשרטט את הפרויקט ${inComputer(target)}?\n\nרק ${target === "Mac" ? "MacBook" : "מחשב המשרד"} ייקח אותו.`);
        }
        if (pick && !(has && !same(pick, has))) {
          expect(buttons).toHaveLength(0);
          expect(container.textContent).toContain(pickNote(pick));
        }
        if (pick && has && !same(pick, has)) expect(container.textContent).toContain(conflictText(pick, true));
        if (!pick) expect(container.textContent).not.toContain("נבחר רק");
        expect(api.setProjectComputer).not.toHaveBeenCalled();
      });
    }
  }

  it("a first placement says it was placed, a move says it was moved", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "ready" }], claims: [],
    }));
    show(project("ready_for_work"));
    fireEvent.click(await screen.findByRole("button", { name: "לשרטט ב-MacBook" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הפרויקט שובץ ב-MacBook"));
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringMatching(/הועבר/));
  });

  it("a move of a project that a computer has says it was moved", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "ready" }],
    }));
    show(project("corrections"));
    fireEvent.click(await screen.findByRole("button", { name: "העברה ל-MacBook" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הפרויקט הועבר ל-MacBook"));
  });
});

describe("23.12: a project that is being drawn (QA finding 4)", () => {
  const onMac = (seenMin: number, state: string | null) => status({
    computers: [{ name: "PC", seen_at: ago(1), state: "ready" }, { name: "Mac", seen_at: ago(seenMin), state }],
    claims: [{ code: "EV-2026-0042", computer: "Mac", claimed_at: ago(60), by_owner: false }],
  });

  // 23.12 round 3: drawn only when its state says so; otherwise marked in work there, no wait.
  for (const state of ["ready", "held: AutoCAD in use", "held: drawing EV-2026-0042", null]) {
    it(`in work, its computer checked in 3 minutes ago (state ${state ?? "none"}): no wait`, () => {
      const v = projectComputerView(onMac(3, state), project("in_work"), NOW)!;
      expect(v.drawing).toBe(state === "held: drawing EV-2026-0042" ? "Mac" : null);
      expect(v.inWorkOn).toBe(state === "held: drawing EV-2026-0042" ? null : "Mac");
      expect(v.waiting).toBeNull();
      expect(v.noReport).toBeNull();
    });
  }

  it("in work, its computer silent for more than 5 minutes: no report since its last check-in", () => {
    const v = projectComputerView(onMac(40, "ready"), project("in_work"), NOW)!;
    expect(v.drawing).toBeNull();
    expect(v.waiting).toBeNull();
    expect(v.noReport).toEqual({ computer: "Mac", since: ago(40) });
  });

  it("not in work (corrections), a held computer still waits", () => {
    const v = projectComputerView(onMac(1, "held: AutoCAD in use"), project("corrections"), NOW)!;
    expect(v.drawing).toBeNull();
    expect(v.waiting?.why).toBe("לא לוקח עבודות עכשיו");
  });

  it("the card: a plain line while it is drawn, no amber box", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0042" }],
      claims: [{ code: "EV-2026-0042", computer: "PC", claimed_at: new Date(Date.now() - 50 * 60000).toISOString(), by_owner: false }],
    }));
    const { container } = show(project("in_work"));
    expect(await screen.findByText("משורטט עכשיו במחשב המשרד.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).not.toMatch(/ממתין|לא לוקח|לא מחובר/);
  });

  it("the card: a drawing computer silent for 20 minutes: 'no report since', never 'not connected' or 'off'", async () => {
    const seen = new Date(Date.now() - 20 * 60000).toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "Mac", seen_at: seen, state: "ready" }],
      claims: [{ code: "EV-2026-0042", computer: "Mac", claimed_at: new Date(Date.now() - 50 * 60000).toISOString(), by_owner: false }],
    }));
    const { container } = show(project("in_work"));
    const box = await screen.findByRole("status");
    expect(box.textContent).toMatch(/^אין דיווח מ-MacBook מאז (היום |\d\d\.\d\d, )\d\d:\d\d$/);
    expect(container.textContent).not.toMatch(/לא מחובר|כבוי|ממתין/);
  });

  it("joins 'from' to the computer's name", () => {
    expect(fromComputer("PC")).toBe("ממחשב המשרד");
    expect(fromComputer("Mac")).toBe("מ-MacBook");
  });
});

describe("23.12: one 5-minute rule in the whole card", () => {
  it("checked in 4:59 ago is recent, 5:01 ago is not", () => {
    expect(checkedInRecently({ name: "PC", seen_at: new Date(NOW - 299000).toISOString() }, NOW)).toBe(true);
    expect(checkedInRecently({ name: "PC", seen_at: new Date(NOW - 300000).toISOString() }, NOW)).toBe(true);
    expect(checkedInRecently({ name: "PC", seen_at: new Date(NOW - 301000).toISOString() }, NOW)).toBe(false);
  });

  it("silent 5:10 with state 'ready': the reason is 'no report', never 'ready'", () => {
    const c = [{ name: "Mac", seen_at: new Date(NOW - 310000).toISOString(), state: "ready" }];
    const w = waitingFor("Mac", ago(60), c, NOW);
    expect(w?.why).not.toBe("מוכן");
    expect(w?.why).toMatch(/^אין דיווח מהמחשב מאז /);
  });

  it("silent 5:10 with a held state: 'no report', not 'not taking work'", () => {
    const c = [{ name: "Mac", seen_at: new Date(NOW - 310000).toISOString(), state: "held: x" }];
    expect(waitingFor("Mac", ago(60), c, NOW)?.why).toMatch(/^אין דיווח/);
  });
});

describe("23.12: no computer ready, none picked, none has it (QA gap)", () => {
  it("says no drawing computer is available now", () => {
    const off = status({ claims: [], computers: [{ name: "PC", seen_at: ago(30), state: "ready" }, { name: "Mac", seen_at: ago(1), state: "held: x" }] });
    expect(projectComputerView(off, project("ready_for_work"), NOW)?.noneReady).toBe(true);
    expect(projectComputerView(status({ claims: [], computers: [] }), project("ready_for_work"), NOW)?.noneReady).toBe(true);
  });

  it("not said when a computer is ready, when one is picked, or when the project has a computer", () => {
    expect(projectComputerView(status({ claims: [] }), project("ready_for_work"), NOW)?.noneReady).toBe(false);
    const off = [{ name: "PC", seen_at: ago(30), state: "ready" }];
    expect(projectComputerView(status({ claims: [], computer: "PC", computers: off }), project("ready_for_work"), NOW)?.noneReady).toBe(false);
    expect(projectComputerView(status({ computers: off }), project("ready_for_work"), NOW)?.noneReady).toBe(false);
  });

  it("the card says it", async () => {
    api.bridgeStatus.mockResolvedValue(status({ claims: [], computers: [{ name: "PC", seen_at: new Date(Date.now() - 30 * 60000).toISOString(), state: "ready" }] }));
    show(project("ready_for_work"));
    expect((await screen.findByRole("status")).textContent).toBe("אין עכשיו מחשב שרטוט פנוי");
    expect(screen.getByText("המחשב הפנוי הראשון ייקח אותו.")).toBeTruthy();
  });
});

/**
 * 23.12.2026, round 2: the state text of a station that draws ("held: drawing <code>", measured on TEST tonight), the
 * move while it is drawn (review P11), and the wording faults of the check (H1-H5).
 */
describe("23.12 round 2: a computer that says it is drawing a project", () => {
  const drawingOn = (name: "PC" | "Mac", code: string, seenMin = 1, claimOn: string | null = name, pick: string | null = null) => status({
    computer: pick,
    computers: [
      { name: "PC", seen_at: ago(name === "PC" ? seenMin : 1), state: name === "PC" ? `held: drawing ${code}` : "ready" },
      { name: "Mac", seen_at: ago(name === "Mac" ? seenMin : 1), state: name === "Mac" ? `held: drawing ${code}` : "ready" },
    ],
    claims: claimOn ? [{ code: "EV-2026-0042", computer: claimOn, claimed_at: ago(60), by_owner: false }] : [],
  });

  // A final run never passes through in_work; other runs reach it only after their first step.
  for (const s of ["final_requested", "ready_for_work", "corrections", "in_work", "in_review"] as const) {
    it(`this project (${s}) is being drawn there: no wait, no move`, () => {
      const v = projectComputerView(drawingOn("Mac", "EV-2026-0042"), project(s), NOW)!;
      expect(v.drawing).toBe("Mac");
      expect(v.waiting).toBeNull();
      expect(v.queued).toBeNull();
      expect(v.noReport).toBeNull();
      expect(v.moveTo).toEqual([]);
    });
  }

  it("a 'drawing' state older than 5 minutes is not drawing: the old wait says there is no report", () => {
    const v = projectComputerView(drawingOn("Mac", "EV-2026-0042", 6), project("final_requested"), NOW)!;
    expect(v.drawing).toBeNull();
    expect(v.waiting?.why).toMatch(/^אין דיווח מהמחשב מאז /);
  });

  it("only the exact form with a project code counts; any other 'held' is a hold, as before", () => {
    for (const state of ["held: drawing EV-2026-0042 now", "held: drawing ev-2026-0042", "held:drawing EV-2026-0042", "held: drawing ", "held: drawing", "held"]) {
      const st = status({ computers: [{ name: "PC", seen_at: ago(1), state }, { name: "Mac", seen_at: ago(1), state: "ready" }] });
      const v = projectComputerView(st, project("ready_for_work"), NOW)!;
      expect(v.drawing, state).toBeNull();
      expect(v.queued, state).toBeNull();
      expect(v.waiting?.why, state).toBe("לא לוקח עבודות עכשיו");
    }
  });

  it("another project that waits for that computer waits in line, calmly", () => {
    const v = projectComputerView(drawingOn("PC", "EV-2026-0013"), project("ready_for_work"), NOW)!;
    expect(v.drawing).toBeNull();
    expect(v.queued).toEqual({ computer: "PC", code: "EV-2026-0013" });
    expect(v.waiting).toBeNull();
  });

  it("in work, but its computer says it draws another project: not 'being drawn', it waits in line", () => {
    const v = projectComputerView(drawingOn("PC", "EV-2026-0013"), project("in_work"), NOW)!;
    expect(v.drawing).toBeNull();
    expect(v.noReport).toBeNull();
    expect(v.queued).toEqual({ computer: "PC", code: "EV-2026-0013" });
  });

  it("no computer has it, the picked one draws another project: waits in line for the picked one", () => {
    const v = projectComputerView(drawingOn("Mac", "EV-2026-0013", 1, null, "Mac"), project("ready_for_work"), NOW)!;
    expect(v.queued).toEqual({ computer: "Mac", code: "EV-2026-0013" });
    expect(v.waiting).toBeNull();
  });

  it("round 3: in work and its computer checked in lately is NOT 'being drawn' unless its state says so; the move stays", () => {
    for (const state of ["ready", "held: AutoCAD in use", null]) {
      const st = status({ computers: [{ name: "PC", seen_at: ago(2), state }, { name: "Mac", seen_at: ago(1), state: "ready" }] });
      expect(projectComputerView(st, project("in_work"), NOW)?.drawing, String(state)).toBeNull();
      expect(projectComputerView(st, project("in_work"), NOW)?.inWorkOn, String(state)).toBe("PC");
      expect(projectComputerView(st, project("in_work"), NOW)?.moveTo, String(state)).toEqual(["Mac"]);
    }
  });

  it("the card of the project being drawn: the plain line, the no-move line, no button, no amber box, no English", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0042" }, { name: "Mac", seen_at: new Date().toISOString(), state: "ready" }],
    }));
    const { container } = show(project("final_requested"));
    expect(await screen.findByText("משורטט עכשיו במחשב המשרד.")).toBeTruthy();
    expect(screen.getByText(NO_MOVE_WHILE_DRAWN)).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).not.toMatch(/ממתין|לא לוקח|held|drawing/);
  });

  it("the card of another project: a calm line that the computer draws that code now and this one waits in line", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0013" }, { name: "Mac", seen_at: new Date().toISOString(), state: "ready" }],
    }));
    const { container } = show(project("ready_for_work"));
    await screen.findByRole("group", { name: "מחשב השרטוט" });
    expect(container.textContent).toContain("מחשב המשרד משרטט עכשיו את EV-2026-0013. הפרויקט הזה ממתין בתור.");
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).not.toMatch(/לא לוקח|משורטט עכשיו|held|drawing/);
  });

  it("a hold's own English reason is never shown", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "held: AutoCAD in use" }],
    }));
    const { container } = show(project("corrections"));
    expect((await screen.findByRole("status")).textContent).toContain("לא לוקח עבודות עכשיו");
    expect(container.textContent).not.toMatch(/held|AutoCAD in use/);
  });

  it("a conflict while it is drawn: never 'being drawn now' together with 'will not advance' or 'no computer will take it'", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computer: "Mac",
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0042" }, { name: "Mac", seen_at: new Date().toISOString(), state: "ready" }],
    }));
    const { container } = show(project("in_work"));
    expect(await screen.findByText("משורטט עכשיו במחשב המשרד.")).toBeTruthy();
    expect(container.textContent).not.toMatch(/לא יתקדם|לכן אף מחשב/);
    expect(container.textContent).toContain(conflictText("Mac", false, true));
    expect(conflictText("Mac", false, true)).toBe(
      'נבחר "רק MacBook": אחרי השרטוט הזה אף מחשב לא ייקח את הפרויקט. אפשר לשנות את "משרטט ב:" בתחתית רשימת הפרויקטים.');
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("23.12 round 2: the wording faults of the check", () => {
  beforeEach(() => { api.setProjectComputer.mockClear(); });

  it("H1: the pick line never says the picked computer draws now, even when it is held", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computer: "Mac", claims: [],
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "ready" }, { name: "Mac", seen_at: new Date().toISOString(), state: "held: x" }],
    }));
    const { container } = show(project("ready_for_work"));
    await screen.findByText("רק MacBook ייקח אותו");
    const text = container.textContent ?? "";
    expect(text).toContain(pickNote("Mac"));
    expect(text).not.toMatch(/משרטט עכשיו|ורק הוא|במחשב אחר/);
    expect(pickNote("Mac")).toContain("למחשב השני");
  });

  it("H2: a silent computer's time is shown once, when the wait began at its last check-in", () => {
    const w = waitingFor("Mac", ago(120), [{ name: "Mac", seen_at: ago(90), state: "ready" }], NOW)!;
    expect(waitSince(w, NOW)).toBeNull();
    // A claim after its last check-in: two different times, both said.
    const later = waitingFor("Mac", ago(10), [{ name: "Mac", seen_at: ago(90), state: "ready" }], NOW)!;
    expect(waitSince(later, NOW)).not.toBeNull();
    // A computer that never checked in: the time of the claim, said once (the reason has no time).
    expect(waitSince(waitingFor("Mac", ago(30), [], NOW)!, NOW)).not.toBeNull();
  });

  it("H2 on the card: the time appears once", async () => {
    const seen = new Date(Date.now() - 45 * 60000).toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "ready" }, { name: "Mac", seen_at: seen, state: "ready" }],
      claims: [{ code: "EV-2026-0042", computer: "Mac", claimed_at: new Date(Date.now() - 120 * 60000).toISOString(), by_owner: false }],
    }));
    show(project("corrections"));
    const box = await screen.findByRole("status");
    const t = new Date(seen).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
    expect(box.textContent?.split(t).length).toBe(2);
    expect(box.textContent).toMatch(/^ממתין ל-MacBookאין דיווח מהמחשב מאז /);
  });

  it("H3: after the owner placed or moved it by hand, one neutral tag", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      claims: [{ code: "EV-2026-0042", computer: "Mac", claimed_at: new Date().toISOString(), by_owner: true }],
    }));
    const { container } = show(project("ready_for_work"));
    expect(await screen.findByText("· נקבע ידנית", { exact: false })).toBeTruthy();
    expect(container.textContent).not.toMatch(/הועבר ידנית/);
  });

  it("H4: the conflict line is shorter than before and says no computer takes the project", () => {
    const old = 'נבחר רק MacBook, והפרויקט במחשב המשרד: הוא לא יתקדם עד שתעביר אותו ל-MacBook, או שתחזיר ל"אוטומטי" בתחתית רשימת הפרויקטים.';
    expect(conflictText("Mac", true).length).toBeLessThan(old.length - 15);
    expect(conflictText("Mac", false).length).toBeLessThan(old.length);
    expect(conflictText("Mac", true)).not.toMatch(/במחשב המשרד|תחזיר ל"אוטומטי"/);
  });
});

describe("23.12 round 2: a move to a computer that is not available now", () => {
  beforeEach(() => { api.setProjectComputer.mockClear(); });
  const t = () => new Date().toISOString();
  const old = () => new Date(Date.now() - 3 * 3600000).toISOString();

  it("the confirm texts", () => {
    expect(moveAsk("PC", "Mac", true)).toBe("להעביר את הפרויקט ל-MacBook?\n\nתיקיית העבודה שלו נשארת במחשב המשרד עד שהתיקיות יסונכרנו.");
    expect(moveAsk("PC", "Mac", false)).toBe(
      "להעביר את הפרויקט ל-MacBook?\n\nכרגע MacBook לא זמין, והפרויקט ימתין לו.\nתיקיית העבודה שלו נשארת במחשב המשרד עד שהתיקיות יסונכרנו.");
    expect(moveAsk(null, "PC", false)).toBe("לשרטט את הפרויקט במחשב המשרד?\n\nכרגע מחשב המשרד לא זמין, והפרויקט ימתין לו.\nרק מחשב המשרד ייקח אותו.");
    expect(moveAsk(null, "PC", true)).toBe("לשרטט את הפרויקט במחשב המשרד?\n\nרק מחשב המשרד ייקח אותו.");
  });

  for (const [what, mac] of [
    ["held", { name: "Mac", seen_at: t(), state: "held: AutoCAD in use" }],
    ["silent for 3 hours", { name: "Mac", seen_at: old(), state: "ready" }],
    ["drawing another project", { name: "Mac", seen_at: t(), state: "held: drawing EV-2026-0013" }],
    ["connected, not ready", { name: "Mac", seen_at: t(), state: "starting" }],
  ] as const) {
    it(`a target that is ${what}: still offered, and the confirm says it is not available and the project will wait`, async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      api.bridgeStatus.mockResolvedValue(status({ computers: [{ name: "PC", seen_at: t(), state: "ready" }, { ...mac }] }));
      show(project("corrections"));
      fireEvent.click(await screen.findByRole("button", { name: "העברה ל-MacBook" }));
      expect(confirm).toHaveBeenCalledWith(moveAsk("PC", "Mac", false));
      expect(String(confirm.mock.calls[0][0])).toContain("כרגע MacBook לא זמין, והפרויקט ימתין לו.");
      expect(api.setProjectComputer).not.toHaveBeenCalled();
    });
  }

  it("a first placement on a silent computer says the same", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    api.bridgeStatus.mockResolvedValue(status({ claims: [], computers: [{ name: "PC", seen_at: old(), state: "ready" }, { name: "Mac", seen_at: t(), state: "ready" }] }));
    show(project("ready_for_work"));
    fireEvent.click(await screen.findByRole("button", { name: "לשרטט במחשב המשרד" }));
    expect(confirm).toHaveBeenCalledWith(moveAsk(null, "PC", false));
  });

  it("a ready target: the confirm has no 'not available' line", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    api.bridgeStatus.mockResolvedValue(status({ computers: [{ name: "PC", seen_at: t(), state: "ready" }, { name: "Mac", seen_at: t(), state: "ready" }] }));
    show(project("corrections"));
    fireEvent.click(await screen.findByRole("button", { name: "העברה ל-MacBook" }));
    expect(String(confirm.mock.calls[0][0])).not.toMatch(/לא זמין/);
  });
});

/**
 * 23.12.2026, round 3: the second check's findings N1, N3, N4, the dead-run trap, and its wording nits.
 */
describe("23.12 round 3: N1, no pick line while the project is drawn", () => {
  it("pick PC, project on PC, PC draws it: no pick line under the no-move line", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computer: "PC",
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0042" }, { name: "Mac", seen_at: new Date().toISOString(), state: "ready" }],
    }));
    const { container } = show(project("final_requested"));
    expect(await screen.findByText(NO_MOVE_WHILE_DRAWN)).toBeTruthy();
    expect(container.textContent).not.toContain(pickNote("PC"));
    expect(container.textContent).not.toMatch(/למחשב השני/);
  });

  it("the same pick, not drawn: the pick line is there", async () => {
    api.bridgeStatus.mockResolvedValue(status({
      computer: "PC",
      computers: [{ name: "PC", seen_at: new Date().toISOString(), state: "ready" }, { name: "Mac", seen_at: new Date().toISOString(), state: "ready" }],
    }));
    const { container } = show(project("corrections"));
    await screen.findByRole("group", { name: "מחשב השרטוט" });
    expect(container.textContent).toContain(pickNote("PC"));
  });
});

describe("23.12 round 3: the dead-run trap (in work, nothing says it draws it)", () => {
  beforeEach(() => { api.setProjectComputer.mockClear(); });
  const t = () => new Date().toISOString();

  it("its computer checked in a minute ago with 'ready': a neutral line, not 'being drawn', and the move is offered", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    api.bridgeStatus.mockResolvedValue(status({ computers: [{ name: "PC", seen_at: t(), state: "ready" }, { name: "Mac", seen_at: t(), state: "ready" }] }));
    const { container } = show(project("in_work"));
    expect(await screen.findByText('מסומן "בעבודה" במחשב המשרד.')).toBeTruthy();
    expect(container.textContent).not.toMatch(/משורטט עכשיו|אי אפשר להעביר|ממתין/);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "העברה ל-MacBook" }));
    expect(confirm).toHaveBeenCalledWith(
      'להעביר את הפרויקט ל-MacBook?\n\nהפרויקט מסומן "בעבודה" במחשב המשרד. להעביר אותו רק אם מחשב המשרד לא משרטט אותו עכשיו.\nתיקיית העבודה שלו נשארת במחשב המשרד עד שהתיקיות יסונכרנו.');
    expect(api.setProjectComputer).not.toHaveBeenCalled();
  });

  it("a hold set during a run ('held: <reason>'): the same neutral line, no amber 'not taking work'", async () => {
    api.bridgeStatus.mockResolvedValue(status({ computers: [{ name: "PC", seen_at: t(), state: "held: AutoCAD in use" }, { name: "Mac", seen_at: t(), state: "ready" }] }));
    const { container } = show(project("in_work"));
    expect(await screen.findByText('מסומן "בעבודה" במחשב המשרד.')).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).not.toMatch(/לא לוקח|משורטט עכשיו/);
    expect(screen.getByRole("button", { name: "העברה ל-MacBook" })).toBeTruthy();
  });

  it("its state says it draws this project: being drawn, no move (unchanged)", () => {
    const st = status({ computers: [{ name: "PC", seen_at: ago(1), state: "held: drawing EV-2026-0042" }, { name: "Mac", seen_at: ago(1), state: "ready" }] });
    const v = projectComputerView(st, project("in_work"), NOW)!;
    expect(v.drawing).toBe("PC");
    expect(v.inWorkOn).toBeNull();
    expect(v.moveTo).toEqual([]);
  });

  it("the confirm's line: only for a project in work, and only for a move", () => {
    expect(markedText("Mac")).toBe('הפרויקט מסומן "בעבודה" ב-MacBook. להעביר אותו רק אם MacBook לא משרטט אותו עכשיו.');
    expect(moveAsk("PC", "Mac", true)).not.toMatch(/מסומן/);
    expect(moveAsk(null, "Mac", true, "PC")).not.toMatch(/מסומן/);
    expect(projectComputerView(status(), project("corrections"), NOW)?.markedOn).toBeNull();
    expect(projectComputerView(status(), project("in_work"), NOW)?.markedOn).toBe("PC");
    // silent over 5 minutes (no report): the move's confirm says it too
    const silent = status({ computers: [{ name: "PC", seen_at: ago(40), state: "ready" }, { name: "Mac", seen_at: ago(1), state: "ready" }] });
    expect(projectComputerView(silent, project("in_work"), NOW)?.markedOn).toBe("PC");
    expect(projectComputerView(silent, project("in_work"), NOW)?.inWorkOn).toBeNull();
  });
});

describe("23.12 round 3: N4, computers busy drawing are not an alarm", () => {
  const t = () => new Date().toISOString();

  it("both drawing other projects: a calm line, no amber box", async () => {
    api.bridgeStatus.mockResolvedValue(status({ claims: [], computers: [
      { name: "Mac", seen_at: t(), state: "held: drawing EV-2026-0013" }, { name: "PC", seen_at: t(), state: "held: drawing ST-2026-0002" }] }));
    const { container } = show(project("ready_for_work"));
    await screen.findByRole("group", { name: "מחשב השרטוט" });
    expect(container.textContent).toContain("המחשבים משרטטים עכשיו פרויקטים אחרים. הפרויקט הזה ממתין בתור.");
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).not.toContain("אין עכשיו מחשב שרטוט פנוי");
  });

  it("one computer, drawing another project: the calm line names it and the code", async () => {
    api.bridgeStatus.mockResolvedValue(status({ claims: [], computers: [{ name: "PC", seen_at: t(), state: "held: drawing EV-2026-0013" }] }));
    const { container } = show(project("ready_for_work"));
    await screen.findByRole("group", { name: "מחשב השרטוט" });
    expect(container.textContent).toContain("מחשב המשרד משרטט עכשיו את EV-2026-0013. הפרויקט הזה ממתין בתור.");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("no computer ready for another reason (silent, held, or one drawing and one silent): the amber line stays", () => {
    const old = ago(30);
    for (const computers of [
      [{ name: "PC", seen_at: old, state: "ready" }],
      [{ name: "PC", seen_at: ago(1), state: "held: AutoCAD in use" }],
      [{ name: "PC", seen_at: ago(1), state: "held: drawing EV-2026-0013" }, { name: "Mac", seen_at: old, state: "ready" }],
      [{ name: "PC", seen_at: ago(1), state: "held: drawing EV-2026-0013" }, { name: "Mac", seen_at: old, state: "held: drawing EV-2026-0014" }],
    ]) {
      const v = projectComputerView(status({ claims: [], computers }), project("ready_for_work"), NOW)!;
      expect(v.noneReady, JSON.stringify(computers)).toBe(true);
      expect(v.allBusy).toBe(false);
    }
  });
});

describe("23.12 round 3: N3, two computers that both say they draw this project", () => {
  it("both are named, the one that has it first", async () => {
    api.bridgeStatus.mockResolvedValue(status({ computers: [
      { name: "Mac", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0042" },
      { name: "PC", seen_at: new Date().toISOString(), state: "held: drawing EV-2026-0042" }] }));
    const { container } = show(project("final_requested"));
    expect(await screen.findByText("משורטט עכשיו גם במחשב המשרד וגם ב-MacBook.")).toBeTruthy();
    expect(screen.getByText(NO_MOVE_WHILE_DRAWN)).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(container.textContent).toContain("הפרויקט במחשב המשרד");
  });

  it("drawnWhere: one computer, or both", () => {
    expect(drawnWhere(["Mac"])).toBe("ב-MacBook");
    expect(drawnWhere(["Mac", "PC"])).toBe("גם ב-MacBook וגם במחשב המשרד");
  });
});

describe("23.12 round 3: the checker's wording", () => {
  it("the exact lines", () => {
    expect(NO_MOVE_WHILE_DRAWN).toBe("אי אפשר להעביר את הפרויקט בזמן שהוא משורטט.");
    expect(pickNote("Mac")).toBe("בתחתית רשימת הפרויקטים נבחר לשרטט רק ב-MacBook. כדי לתת את הפרויקט למחשב השני, קודם משנים שם.");
    expect(pickNote("Mac")).not.toMatch(/ב"משרטט ב:"/);
    expect(pickNote("PC").split(" ").length).toBeLessThan(19);
  });
});
