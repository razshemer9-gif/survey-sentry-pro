/**
 * The storage-system project (owner, 9.12.2026): opened as "storage" with its own form, its
 * own wizard screens, and the answers saved as form "storage".
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { EventDetails, Project } from "@/lib/projects/api";

const api = vi.hoisted(() => ({
  MASS_EVENT: "mass_event",
  STORAGE: "storage",
  BUSINESS: "business_license",
  createProject: vi.fn(),
  getProject: vi.fn(),
  listFiles: vi.fn(async () => []),
  listParties: vi.fn(async () => []),
  listPartyIds: vi.fn(async () => []),
  missingEssentials: vi.fn(async () => [] as string[]),
  finalMissing: vi.fn(async () => [] as string[]),
  setDetails: vi.fn(async (p: Project, d: EventDetails) => ({ ...p, details: d, row_version: p.row_version + 1 })),
  setStatus: vi.fn(async (p: Project) => p),
  updateDetails: vi.fn(async (p: Project, b: Partial<Project>) => ({ ...p, ...b, row_version: p.row_version + 1 })),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("@/lib/projects/files", () => ({ uuid: () => "00000000-0000-4000-8000-000000000001" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("./FilesSection", () => ({
  BaseSection: () => <div>תוכנית בסיס כאן</div>,
  InstructionsSection: () => <div>הוראות כאן</div>,
  DocsSection: () => <div>מסמכים כאן</div>,
  unsentCount: () => 0,
  useAutoUpload: () => "local_only",
}));
vi.mock("./shared", async (orig) => ({
  ...(await orig<typeof import("./shared")>()),
  useProjectsAccess: () => ({ isLoading: false, data: { isOwner: false, allowed: true, canCreate: true } }),
}));

import NewProject from "./NewProject";
import EventWizard from "./EventWizard";

function storageProject(details: EventDetails): Project {
  return {
    id: "s1", code: "ST-1", type_code: "storage", title: "TEST אתר", site_address: null, event_date: null, expected_attendance: null,
    notes: null, details, status: "draft", status_before_hold: null, current_round: 0, row_version: 3, created_by: "u1",
    created_at: "2026-12-09T10:00:00Z", updated_at: "2026-12-09T10:00:00Z",
  } as Project;
}

function at(url: string, el: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/projects/new" element={el} />
          <Route path="/projects/:id/form" element={el} />
          <Route path="/projects/:id" element={<p>עמוד הפרויקט</p>} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("storage project", () => {
  it("opens as a storage project with the storage form, no plan/binder choice", async () => {
    api.createProject.mockImplementation(async () => storageProject({}));
    at("/projects/new", <NewProject />);
    fireEvent.click(screen.getByRole("radio", { name: /מערכת אגירה/ }));
    expect(screen.queryByText("מה מזמינים?")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/מתנ"ס נינה/), { target: { value: "TEST אתר" } });
    fireEvent.click(screen.getByRole("button", { name: /פתיחת הפרויקט/ }));
    await waitFor(() => expect(api.setDetails).toHaveBeenCalled());
    expect(api.createProject.mock.calls[0][1]).toBe("storage");
    expect(api.setDetails.mock.calls[0][1]).toEqual({ form: "storage" });
  });

  it("an event is still the default, with the plan/binder choice", () => {
    at("/projects/new", <NewProject />);
    expect(screen.getByRole("radio", { name: /אירוע המוני/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("מה מזמינים?")).toBeTruthy();
  });

  it("the wizard shows the storage screens and saves as form storage", async () => {
    api.getProject.mockResolvedValue(storageProject({ form: "storage" }));
    at("/projects/s1/form?step=st_system", <EventWizard />);
    expect(await screen.findByText("מיקום המערכת")).toBeTruthy();
    for (const l of ["חיצוני קרוב", "חיצוני רחוק", "על גג", "פנימי"]) expect(screen.getByRole("radio", { name: l })).toBeTruthy();
    expect(screen.queryByText(/גדר/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "על גג" }));
    fireEvent.click(screen.getByRole("button", { name: /הבא/ }));
    await waitFor(() => expect(api.setDetails).toHaveBeenCalled());
    expect(api.setDetails.mock.calls.at(-1)![1]).toEqual({ form: "storage", location: "roof" });
    expect((await screen.findAllByText(/ברז כיבוי 3"/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("radio", { name: "המשרד ימצא" })).toBeTruthy();
  });
});

describe("business-licence project (15.12.2026)", () => {
  const bl = (details: EventDetails) => ({ ...storageProject(details), id: "b1", code: "BL-1", type_code: "business_license" } as Project);

  it("opens as a business-licence project with its own form, no plan/binder choice", async () => {
    api.createProject.mockImplementation(async () => bl({}));
    at("/projects/new", <NewProject />);
    fireEvent.click(screen.getByRole("radio", { name: /רישוי עסקים/ }));
    expect(screen.queryByText("מה מזמינים?")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/היכל התרבות/), { target: { value: "TEST עסק" } });
    fireEvent.click(screen.getByRole("button", { name: /פתיחת הפרויקט/ }));
    await waitFor(() => expect(api.setDetails).toHaveBeenCalled());
    expect(api.createProject.mock.calls[0][1]).toBe("business_license");
    expect(api.setDetails.mock.calls[0][1]).toEqual({ form: "business" });
  });

  it("the wizard shows the safety-systems screen and saves as form business", async () => {
    api.getProject.mockResolvedValue(bl({ form: "business" }));
    at("/projects/b1/form?step=bl_systems", <EventWizard />);
    expect(await screen.findByText("מתזים (ספרינקלרים)")).toBeTruthy();
    expect(screen.getByText("רחבת היערכות לכבאות")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("radio", { name: "יש" })[0]);
    fireEvent.click(screen.getByRole("button", { name: /הבא/ }));
    await waitFor(() => expect(api.setDetails).toHaveBeenCalled());
    expect(api.setDetails.mock.calls.at(-1)![1]).toEqual({ form: "business", sprinklers: "yes" });
  });
});
