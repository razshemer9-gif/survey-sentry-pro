/**
 * The projects list (owner, 18.12.2026): grouped by whose move it is, "what waits for me" first, every active
 * project in sight and only what is behind folded; the Shemer CAD switch last on the owner's screen. A worker sees
 * his own groups, the database's words, and no switch.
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

  it("owner: grouped by whose move it is, his own first, every active project in sight, what is behind folded", async () => {
    api.listProjects.mockResolvedValue([
      p("1", "פסטיבל", "in_review"), p("2", "מחסן", "submitted"), p("3", "מספרה", "in_work"),
      p("4", "קיוסק", "corrections", { current_round: 2 }), p("5", "יריד", "draft"), p("6", "ישן", "cancelled"),
    ]);
    show();
    const mine = await screen.findByRole("region", { name: /מחכה לך/ });
    expect(within(mine).getByText("2")).toBeTruthy();
    expect(within(mine).getByText("פסטיבל")).toBeTruthy();
    expect(within(mine).getByText("לבדוק גרסה")).toBeTruthy();
    expect(within(mine).getByText("לאשר התחלת עבודה")).toBeTruthy();
    // The office's and the worker's projects are in sight too, not behind a tap.
    const office = screen.getByRole("region", { name: /אצל המשרד/ });
    expect(within(office).getByText("מספרה")).toBeTruthy();
    expect(within(office).getByText("בתיקון · סבב 2")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: /אצל העובד/ })).getByText("יריד")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /מושהים/ })).toBeNull();
    // Only what is behind is folded.
    const done = screen.getByRole("button", { name: /הסתיימו ובוטלו/ });
    expect(done.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("ישן")).toBeNull();
    fireEvent.click(done);
    expect(screen.getByText("ישן")).toBeTruthy();
  });

  it("owner: one big 'new project' button on top of the list, not a small '+' in the bar", async () => {
    api.listProjects.mockResolvedValue([p("1", "פסטיבל", "in_review")]);
    show();
    await screen.findByText("פסטיבל");
    const links = screen.getAllByRole("link", { name: /פרויקט חדש/ });
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toMatch(/פרויקט חדש/);
    expect(links[0].getAttribute("href")).toMatch(/projects\/new$/);
    expect(links[0].compareDocumentPosition(screen.getByRole("region", { name: /מחכה לך/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("an empty list: one button, in the middle", async () => {
    api.listProjects.mockResolvedValue([]);
    show();
    expect(await screen.findByText("עוד אין פרויקטים. אפשר לפתוח פרויקט חדש.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /פרויקט חדש/ })).toHaveLength(1);
  });

  it("owner: the Shemer CAD switch comes after every group", async () => {
    api.listProjects.mockResolvedValue([p("1", "פסטיבל", "in_review"), p("6", "ישן", "cancelled")]);
    show();
    const sw = await screen.findByRole("switch", { name: "כיבוי Shemer CAD" });
    const groups = [screen.getByRole("region", { name: /מחכה לך/ }), screen.getByRole("button", { name: /הסתיימו ובוטלו/ })];
    for (const g of groups) expect(g.compareDocumentPosition(sw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("owner: with nothing waiting for him, the list starts with what is at the office", async () => {
    api.listProjects.mockResolvedValue([p("3", "מספרה", "in_work")]);
    show();
    expect(within(await screen.findByRole("region", { name: /אצל המשרד/ })).getByText("מספרה")).toBeTruthy();
    expect(screen.queryByRole("region", { name: /מחכה לך/ })).toBeNull();
  });

  it("worker: his groups, the database's words, a big 'new project', and no switch", async () => {
    state.isOwner = false;
    api.listProjects.mockResolvedValue([p("1", "פסטיבל", "waiting_answers"), p("2", "מחסן", "in_work"), p("3", "טיוטה שלי", "draft"), p("4", "ישן", "delivered")]);
    api.workerLabel.mockImplementation(async (id: string) => ({ "1": "יש שאלות אליך", "2": "בהכנה", "3": "טיוטה", "4": "נמסר" })[id] ?? null);
    show();
    expect(await screen.findByText("יש שאלות אליך")).toBeTruthy();
    const mine = screen.getByRole("region", { name: /מחכה לך/ });
    expect(within(mine).getByText("2")).toBeTruthy();
    expect(within(mine).getByText("טיוטה שלי")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: /אצל המשרד/ })).getByText("מחסן")).toBeTruthy();
    expect(screen.getByRole("button", { name: /הסתיימו/ }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("link", { name: /פרויקט חדש/ })).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(api.bridgeStatus).not.toHaveBeenCalled();
    // Never the owner's words.
    expect(screen.queryByText("לענות על שאלות")).toBeNull();
  });
});
