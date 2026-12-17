/**
 * The projects list (owner, 16.12.2026): folded by whose move it is, "what waits for me" open first, and the
 * Shemer CAD switch last on the owner's screen. A worker sees his own groups, the database's words, and no switch.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { Project } from "@/lib/projects/api";

const state = vi.hoisted(() => ({ isOwner: true }));
const api = vi.hoisted(() => ({
  listProjects: vi.fn(),
  workerLabel: vi.fn(),
  bridgeStatus: vi.fn(async () => ({ on: true, changed_at: null, seen_at: new Date().toISOString() })),
  setBridgeLaunch: vi.fn(async () => undefined),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("./shared", async (orig) => ({
  ...(await orig<typeof import("./shared")>()),
  useProjectsAccess: () => ({ isLoading: false, isSuccess: true, refetch: vi.fn(), data: { isOwner: state.isOwner, allowed: true, canCreate: true } }),
}));

import ProjectsList from "./ProjectsList";

const p = (id: string, title: string, status: Project["status"], extra: Partial<Project> = {}): Project => ({
  id, code: `EV-${id}`, type_code: "mass_event", title, site_address: null, event_date: null, expected_attendance: null, notes: null,
  details: {}, status, status_before_hold: null, current_round: 0, row_version: 1, created_by: "u1",
  created_at: "2026-12-10T10:00:00Z", updated_at: "2026-12-16T08:00:00Z", ...extra,
} as Project);

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><ProjectsList /></QueryClientProvider></MemoryRouter>);
}

describe("projects list", () => {
  beforeEach(() => { vi.clearAllMocks(); state.isOwner = true; });

  it("owner: folded by whose move it is, his own open first, with what he has to do on each row", async () => {
    api.listProjects.mockResolvedValue([
      p("1", "פסטיבל", "in_review"), p("2", "מחסן", "submitted"), p("3", "מספרה", "in_work"),
      p("4", "קיוסק", "corrections", { current_round: 2 }), p("5", "יריד", "draft"), p("6", "ישן", "cancelled"),
    ]);
    show();
    const mine = await screen.findByRole("button", { name: /מחכה לך/ });
    expect(mine.getAttribute("aria-expanded")).toBe("true");
    expect(within(mine).getByText("2")).toBeTruthy();
    expect(screen.getByText("פסטיבל")).toBeTruthy();
    expect(screen.getByText("לבדוק גרסה")).toBeTruthy();
    expect(screen.getByText("לאשר התחלת עבודה")).toBeTruthy();
    // The other groups are there, folded.
    const office = screen.getByRole("button", { name: /אצל המשרד/ });
    expect(office.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("מספרה")).toBeNull();
    expect(screen.getByRole("button", { name: /אצל העובד/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /הסתיימו ובוטלו/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /מושהים/ })).toBeNull();
    fireEvent.click(office);
    expect(screen.getByText("מספרה")).toBeTruthy();
    expect(screen.getByText("בתיקון · סבב 2")).toBeTruthy();
    // Opening one group does not fold another; a tap on an open group folds it.
    expect(screen.getByText("פסטיבל")).toBeTruthy();
    fireEvent.click(mine);
    expect(screen.queryByText("פסטיבל")).toBeNull();
  });

  it("owner: the Shemer CAD switch comes after every group", async () => {
    api.listProjects.mockResolvedValue([p("1", "פסטיבל", "in_review"), p("6", "ישן", "cancelled")]);
    show();
    const sw = await screen.findByRole("switch", { name: "כיבוי Shemer CAD" });
    const groups = screen.getAllByRole("button", { name: /מחכה לך|הסתיימו ובוטלו/ });
    for (const g of groups) expect(g.compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("owner: with nothing waiting for him, the first group that has projects opens", async () => {
    api.listProjects.mockResolvedValue([p("3", "מספרה", "in_work")]);
    show();
    expect((await screen.findByRole("button", { name: /אצל המשרד/ })).getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByRole("button", { name: /מחכה לך/ })).toBeNull();
    expect(screen.getByText("מספרה")).toBeTruthy();
  });

  it("worker: his groups, the database's words, a big 'new project', and no switch", async () => {
    state.isOwner = false;
    api.listProjects.mockResolvedValue([p("1", "פסטיבל", "waiting_answers"), p("2", "מחסן", "in_work"), p("3", "טיוטה שלי", "draft"), p("4", "ישן", "delivered")]);
    api.workerLabel.mockImplementation(async (id: string) => ({ "1": "יש שאלות אליך", "2": "בהכנה", "3": "טיוטה", "4": "נמסר" })[id] ?? null);
    show();
    expect(await screen.findByText("יש שאלות אליך")).toBeTruthy();
    const mine = screen.getByRole("button", { name: /מחכה לך/ });
    expect(within(mine).getByText("2")).toBeTruthy();
    expect(screen.getByText("טיוטה שלי")).toBeTruthy();
    expect(screen.getByRole("button", { name: /אצל המשרד/ }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: /הסתיימו/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /פרויקט חדש/ })).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(api.bridgeStatus).not.toHaveBeenCalled();
    // Never the owner's words.
    expect(screen.queryByText("לענות על שאלות")).toBeNull();
  });
});
