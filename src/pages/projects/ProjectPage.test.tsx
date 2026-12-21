/**
 * One project's page (owner, 18.12.2026: "I can't find my way, too much text; as few screens as possible"): one card
 * with the stage and what to do now, then a short list whose rows open screens of their own.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Project, ProjectMessage } from "@/lib/projects/api";

const state = vi.hoisted(() => ({ isOwner: false }));
const api = vi.hoisted(() => ({
  getProject: vi.fn(),
  listFiles: vi.fn(async () => []),
  listMessages: vi.fn(async () => [] as ProjectMessage[]),
  workerLabel: vi.fn(async () => "טיוטה"),
  missingEssentials: vi.fn(async () => [] as string[]),
  setStatus: vi.fn(async (p: Project) => p),
  setDetails: vi.fn(), updateDetails: vi.fn(),
  listBuilds: vi.fn(async () => []), listBuildFiles: vi.fn(async () => []), listApprovals: vi.fn(async () => []),
  listBuildMails: vi.fn(async () => []), finalBlockers: vi.fn(async () => []), listEvents: vi.fn(async () => []),
  bridgeStatus: vi.fn(async () => ({ on: true })), postMessage: vi.fn(), setMessageStatus: vi.fn(),
  deleteProject: vi.fn(async () => undefined), approveFinal: vi.fn(), attachFileToCorrection: vi.fn(), listCorrectionFiles: vi.fn(async () => []),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("./shared", async (orig) => ({
  ...(await orig<typeof import("./shared")>()),
  useProjectsAccess: () => ({ isLoading: false, isSuccess: true, data: { isOwner: state.isOwner, allowed: true, canCreate: true } }),
}));
vi.mock("./FilesSection", () => ({
  BaseSection: () => <p>תוכנית בסיס כאן</p>,
  InstructionsSection: () => <p>הוראות כאן</p>,
  DocsSection: () => null,
  SendToOffice: () => <p>העברה למשרד כאן</p>,
  unsentCount: () => 0,
  OpenProduct: () => null,
  OfficeFilesSection: () => null,
  addFileGetId: vi.fn(),
}));
vi.mock("./EventProject", () => ({ EventSummary: () => <p>סיכום הטופס כאן</p>, ResumeForm: () => <button>המשך מילוי הטופס</button> }));
vi.mock("./MessagesSection", () => ({
  QuestionsSection: ({ only }: { only?: string }) => <p>שאלות {only}</p>,
  NotesSection: () => <p>הודעות כאן</p>,
  questionsFor: (m: ProjectMessage[]) => m.filter((x) => x.kind === "question"),
}));
vi.mock("./SiteMapper", () => ({ SiteMapper: () => <p>מפת האתר פתוחה</p> }));

import ProjectPage from "./ProjectPage";

function project(extra: Partial<Project> = {}): Project {
  return {
    id: "p1", code: "EV-1", type_code: "mass_event", title: "פסטיבל", site_address: null, event_date: null, expected_attendance: null,
    notes: null, details: { form: 2, products: { plan: true } }, status: "draft", status_before_hold: null, current_round: 0, row_version: 1,
    created_by: "u1", created_at: "2026-12-10T10:00:00Z", updated_at: "2026-12-16T08:00:00Z", approved_build_id: null, ...extra,
  } as Project;
}

function show(url = "/projects/p1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={qc}>
        <Routes><Route path="/projects/:id" element={<ProjectPage />} /></Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("deleting a project for good (owner, 21.12.2026)", () => {
  beforeEach(() => { vi.clearAllMocks(); state.isOwner = true; });
  const menu = async () => {
    fireEvent.keyDown(await screen.findByRole("button", { name: "פעולות נוספות" }), { key: "Enter" });
  };

  it("the owner deletes a draft after a confirm", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    api.getProject.mockResolvedValue(project());
    show();
    await menu();
    fireEvent.click(await screen.findByText("מחיקה לצמיתות"));
    await vi.waitFor(() => expect(api.deleteProject).toHaveBeenCalledWith(expect.objectContaining({ id: "p1", code: "EV-1" })));
    expect(confirm.mock.calls[0][0]).toMatch(/EV-1/);
  });

  it("nothing is deleted when the confirm is refused", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    api.getProject.mockResolvedValue(project({ status: "cancelled" }));
    show();
    await menu();
    fireEvent.click(await screen.findByText("מחיקה לצמיתות"));
    expect(api.deleteProject).not.toHaveBeenCalled();
  });

  it("a project in work cannot be deleted", async () => {
    api.getProject.mockResolvedValue(project({ status: "in_work" }));
    show();
    await menu();
    expect(await screen.findByText("רענון")).toBeTruthy();
    expect(screen.queryByText("מחיקה לצמיתות")).toBeNull();
  });
});

describe("a worker's project", () => {
  beforeEach(() => { vi.clearAllMocks(); state.isOwner = false; });

  it("a draft: what is missing beside a closed send button, and three rows", async () => {
    api.getProject.mockResolvedValue(project());
    api.missingEssentials.mockResolvedValue(["יום / לילה"]);
    show();
    expect(await screen.findByText("יום / לילה")).toBeTruthy();
    expect((screen.getByRole("button", { name: /שליחה לבדיקה/ }) as HTMLButtonElement).disabled).toBe(true);
    const rows = screen.getByRole("list", { name: "תוכן הפרויקט" });
    expect(within(rows).getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringMatching(/טופס.*חסרים 1/), expect.stringMatching(/קבצים/), expect.stringMatching(/שאלות והודעות/),
    ]);
    expect(screen.queryByText(/גרסאות/)).toBeNull();
  });

  it("the files row opens one screen with the site map, the base plan and the instructions", async () => {
    api.getProject.mockResolvedValue(project());
    show();
    fireEvent.click(await screen.findByRole("button", { name: /^קבצים/ }));
    const files = screen.getByRole("dialog", { name: "קבצים" });
    expect(within(files).getByText("תוכנית בסיס כאן")).toBeTruthy();
    expect(within(files).getByText("הוראות כאן")).toBeTruthy();
    fireEvent.click(within(files).getByRole("button", { name: /מפת האתר/ }));
    expect(screen.getByText("מפת האתר פתוחה")).toBeTruthy();
  });

  it("an open question is the thing to do: one line in the card leads to it", async () => {
    api.getProject.mockResolvedValue(project({ status: "waiting_answers" }));
    api.workerLabel.mockResolvedValue("יש שאלות אליך");
    api.listMessages.mockResolvedValue([
      { id: "q1", kind: "question", audience: "worker", status: "open", body: "יש גדר סביב המתחם?" } as ProjectMessage,
    ]);
    show();
    fireEvent.click(await screen.findByRole("button", { name: /שאלה מחכה לתשובה שלך/ }));
    expect(screen.getByRole("dialog", { name: "שאלות והודעות" }).hidden).toBe(false);
  });
});

describe("the owner's project", () => {
  beforeEach(() => { vi.clearAllMocks(); state.isOwner = true; });

  it("has no versions row before the office made anything, and gets one with the first version", async () => {
    api.getProject.mockResolvedValue(project({ status: "in_work", created_by: "u2" }));
    const { unmount } = show();
    expect(await screen.findByRole("button", { name: /^קבצים/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /גרסאות ותיקונים/ })).toBeNull();
    unmount();
    api.listBuilds.mockResolvedValue([{ id: "b1", kind: "review", build_no: 1, review_file_id: null, created_at: "2026-12-17T10:00:00Z" }] as never);
    show();
    expect(await screen.findByRole("button", { name: /גרסאות ותיקונים.*v1/ })).toBeTruthy();
  });
});
