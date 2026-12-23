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
import { inComputer, ProjectComputer, projectComputerView, toComputer, waitingFor } from "./ProjectComputer";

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
    const v = projectComputerView(status(), project(), NOW)!;
    expect(v.claim?.computer).toBe("PC");
    expect(v.waiting).toBeNull();
    expect(v.moveTo).toEqual(["Mac"]);
  });

  it("a silent computer: waits since its last check-in, or since the claim when that came later", () => {
    const silent = [{ name: "Mac", seen_at: ago(90), state: "ready" }];
    expect(waitingFor("Mac", ago(120), silent, NOW)).toMatchObject({ computer: "Mac", since: ago(90) });
    expect(waitingFor("Mac", ago(10), silent, NOW)).toMatchObject({ since: ago(10) });
    expect(waitingFor("Mac", ago(10), silent, NOW)?.why).toMatch(/לא מחובר/);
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
    expect(projectComputerView(st, project("in_work"), NOW)?.waiting?.computer).toBe("PC");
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
    show();
    expect(await screen.findByText("הפרויקט ב-MacBook")).toBeTruthy();
    const wait = screen.getByRole("status");
    expect(wait.textContent).toMatch(/^ממתין ל-MacBook מאז /);
    expect(wait.textContent).toMatch(/לא מחובר, נראה לאחרונה לפני 45 דק'/);
  });

  it("moves the project to the other computer after a confirm", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const now = new Date().toISOString();
    api.bridgeStatus.mockResolvedValue(status({
      computers: [{ name: "PC", seen_at: now, state: "ready" }, { name: "Mac", seen_at: now, state: "ready" }],
    }));
    show();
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
    show();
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
