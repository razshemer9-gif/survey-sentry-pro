/**
 * Projects as a chat (owner, 19.12.2026): what a person writes is kept as a message, what it holds for the form is
 * written into the form and shown back, and can be taken back. Where the person may not edit the form, or the
 * understanding service does not answer, the message is still a message.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Project, ProjectMessage } from "@/lib/projects/api";

const state = vi.hoisted(() => ({ isOwner: true, userId: "owner" }));
const api = vi.hoisted(() => ({
  listProjects: vi.fn(), workerLabel: vi.fn(async () => "טיוטה"), getProject: vi.fn(),
  listFiles: vi.fn(async () => []), listMessages: vi.fn(), listEvents: vi.fn(async () => []),
  postMessage: vi.fn(), understand: vi.fn(), updateDetails: vi.fn(), setDetails: vi.fn(),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: state.userId } }) }));
vi.mock("../shared", async (orig) => ({
  ...(await orig<typeof import("../shared")>()),
  useProjectsAccess: () => ({ isLoading: false, isSuccess: true, data: { isOwner: state.isOwner, allowed: true, canCreate: true } }),
}));
vi.mock("../FilesSection", () => ({ addFileGetId: vi.fn(), BASE_EXT: /\.pdf$/i, useAutoUpload: () => "local_only" }));
vi.mock("../MessagesSection", () => ({ QuestionsSection: () => <div>שאלות פתוחות</div> }));
vi.mock("../SiteMapper", () => ({ SiteMapper: () => <div>מפה</div> }));

import ChatWorkspace from "./Workspace";

const project = (over: Partial<Project> = {}): Project => ({
  id: "p1", code: "EV-2026-0010", type_code: "mass_event", title: "אירוע חברה", site_address: "גן האירועים, חולון", event_date: null,
  expected_attendance: 800, notes: null, details: { form: 2, products: { plan: true }, exits: 4 }, status: "draft",
  status_before_hold: null, current_round: 0, row_version: 3, created_by: "worker",
  created_at: "2026-12-10T10:00:00Z", updated_at: "2026-12-16T08:00:00Z", ...over,
} as Project);

const note = (over: Partial<ProjectMessage>): ProjectMessage => ({
  id: "n1", project_id: "p1", round_no: null, kind: "note", audience: "worker", parent_id: null, ref_code: null, body: "שלום",
  blocking: false, answer_type: null, payload: null, status: "open", author: "worker", created_at: "2026-12-18T09:00:00Z", ...over,
});

let current: Project;
let messages: ProjectMessage[];

function show(path = "/projects/chat/p1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/projects/chat" element={<ChatWorkspace />} />
          <Route path="/projects/chat/:id" element={<ChatWorkspace />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const write = (text: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "הודעה" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "שליחה" }));
};

describe("projects chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.isOwner = true;
    state.userId = "owner";
    current = project();
    messages = [];
    api.listProjects.mockImplementation(async () => [current, project({ id: "p2", title: "מערכת אגירה", type_code: "storage", status: "in_work", site_address: "אשדוד", details: { form: "storage" } })]);
    api.getProject.mockImplementation(async () => current);
    api.listMessages.mockImplementation(async () => messages);
    api.updateDetails.mockImplementation(async (p: Project, b: Partial<Project>) => (current = { ...p, ...b, row_version: p.row_version + 1 }));
    api.setDetails.mockImplementation(async (p: Project, d: Project["details"]) => (current = { ...p, details: d, row_version: p.row_version + 1 }));
    let n = 0;
    api.postMessage.mockImplementation(async (a: { kind: ProjectMessage["kind"]; body: string; payload?: Record<string, unknown> | null }) => {
      const id = `sent${++n}`;
      messages = [...messages, note({ id, body: a.body, payload: a.payload ?? null, author: state.userId, created_at: new Date().toISOString() })];
      return id;
    });
  });

  it("shows every project by whose move it is, the thread, and the sheet with what is missing", async () => {
    messages = [note({ payload: { intake: { v: 1, state: "written", changes: [{ label: "יציאות", value: "4" }], ask: [] } }, body: "יש 4 יציאות" })];
    show();
    const rail = await screen.findByRole("navigation", { name: "פרויקטים" });
    expect(within(await within(rail).findByRole("region", { name: "אצל העובד" })).getByText("אירוע חברה")).toBeTruthy();
    expect(within(within(rail).getByRole("region", { name: "אצל המשרד" })).getByText("מערכת אגירה")).toBeTruthy();
    // A worker's words, and under them what became of them.
    expect(await screen.findByText("יש 4 יציאות")).toBeTruthy();
    expect(screen.getByText("נכתב בטופס")).toBeTruthy();
    // The sheet: what is known, and what the plan cannot go without.
    const sheet = screen.getByRole("complementary", { name: "דף הפרויקט" });
    expect(within(sheet).getByText("800 איש")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: /תאריך: חסר/ })).toBeTruthy();
    const chips = screen.getByRole("group", { name: "פרטים חסרים" });
    expect(within(chips).getByRole("button", { name: "תאריך" })).toBeTruthy();
    expect(within(chips).queryByRole("button", { name: "קהל צפוי" })).toBeNull();
  });

  it("narrows the rail by kind of work and by a word", async () => {
    show();
    const rail = await screen.findByRole("navigation", { name: "פרויקטים" });
    await within(rail).findByText("מערכת אגירה");
    fireEvent.click(within(rail).getByRole("button", { name: "אגירה" }));
    expect(within(rail).queryByText("אירוע חברה")).toBeNull();
    expect(within(rail).getByText("מערכת אגירה")).toBeTruthy();
    fireEvent.click(within(rail).getByRole("button", { name: "הכול" }));
    fireEvent.change(within(rail).getByRole("textbox", { name: "חיפוש פרויקט" }), { target: { value: "חולון" } });
    expect(within(rail).getByText("אירוע חברה")).toBeTruthy();
    expect(within(rail).queryByText("מערכת אגירה")).toBeNull();
  });

  it("writes what a message holds into the form, keeps the message, and says what it wrote", async () => {
    api.understand.mockResolvedValue({ fields: { exits: 5, event_date: "2027-02-11" }, elements: [{ type: "stage", length: 12, width: 8 }], ask: ["4 על 2: של מה המידות?"] });
    show();
    await screen.findByText("מה ידוע על הפרויקט?");
    write("האירוע ב-11.2, 5 יציאות, במה 12 על 8. 4 על 2");

    await waitFor(() => expect(api.postMessage).toHaveBeenCalled());
    // The service was told the form as it stands.
    const [spec, text] = api.understand.mock.calls[0];
    expect(text).toBe("האירוע ב-11.2, 5 יציאות, במה 12 על 8. 4 על 2");
    expect(spec.kind).toBe("event");
    expect(spec.fields.find((f: { key: string }) => f.key === "exits")).toMatchObject({ now: "4" });
    // The form got the facts, through the same two calls the form's own screens make.
    expect(api.updateDetails.mock.calls[0][1]).toMatchObject({ title: "אירוע חברה", event_date: "2027-02-11", expected_attendance: 800 });
    expect(api.setDetails.mock.calls[0][1]).toMatchObject({ form: 2, exits: 5, facilities: ["stage"], elements: [{ id: "ST-1", type: "stage", length: 12, width: 8 }] });
    // The message carries what became of it.
    expect(api.postMessage.mock.calls[0][0]).toMatchObject({
      projectId: "p1", kind: "note", audience: "worker", body: "האירוע ב-11.2, 5 יציאות, במה 12 על 8. 4 על 2",
      payload: { intake: { state: "written", changes: [
        { label: "תאריך", value: "11.2.2027" }, { label: "יציאות", value: "5", was: "4" }, { label: "במה", value: "12 × 8 מ'" },
      ], ask: ["4 על 2: של מה המידות?"] } },
    });
    expect(await screen.findByText("נכתב בטופס")).toBeTruthy();
    expect(screen.getByText("במקום 4")).toBeTruthy();
    expect(screen.getByText("4 על 2: של מה המידות?")).toBeTruthy();
    // The sheet follows.
    const sheet = screen.getByRole("complementary", { name: "דף הפרויקט" });
    await waitFor(() => expect(within(sheet).getByText("11.2.2027")).toBeTruthy());
  });

  it("takes an update back, and leaves a line that says so", async () => {
    api.understand.mockResolvedValue({ fields: { exits: 5 }, elements: [], ask: [] });
    show();
    await screen.findByText("מה ידוע על הפרויקט?");
    write("5 יציאות");
    fireEvent.click(await screen.findByRole("button", { name: "ביטול העדכון" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledTimes(2));
    expect(api.setDetails.mock.calls[1][1]).toMatchObject({ exits: 4 });
    expect(api.postMessage.mock.calls[1][0]).toMatchObject({ kind: "note", body: "בוטל עדכון הטופס: יציאות", payload: { undo_of: "sent1" } });
    expect(await screen.findByText("העדכון בוטל", { selector: "p.pc-result-cap" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ביטול העדכון" })).toBeNull();
  });

  it("keeps the message when the service does not answer, and says the form was not touched", async () => {
    api.understand.mockRejectedValue(new Error("down"));
    show();
    await screen.findByText("מה ידוע על הפרויקט?");
    write("5 יציאות");
    await waitFor(() => expect(api.postMessage).toHaveBeenCalled());
    expect(api.postMessage.mock.calls[0][0]).toMatchObject({ body: "5 יציאות", payload: { intake: { state: "off", changes: [] } } });
    expect(api.setDetails).not.toHaveBeenCalled();
    expect(await screen.findByText(/ההבנה האוטומטית לא זמינה כרגע/)).toBeTruthy();
  });

  it("says so when the form refused the write, and still keeps the message", async () => {
    api.understand.mockResolvedValue({ fields: { exits: 5 }, elements: [], ask: [] });
    api.setDetails.mockRejectedValue(new Error("conflict"));
    show();
    await screen.findByText("מה ידוע על הפרויקט?");
    write("5 יציאות");
    await waitFor(() => expect(api.postMessage).toHaveBeenCalled());
    expect(api.postMessage.mock.calls[0][0]).toMatchObject({ payload: { intake: { state: "failed" } } });
    expect(await screen.findByText("לא נכתב בטופס")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ביטול העדכון" })).toBeNull();
  });

  it("a worker whose project is at the office writes a plain message: the form is not his to change", async () => {
    state.isOwner = false;
    state.userId = "worker";
    current = project({ status: "in_work" });
    api.workerLabel.mockResolvedValue("בהכנה");
    show();
    expect(await screen.findByPlaceholderText("הודעה למשרד")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "פרטים חסרים" })).toBeNull();
    write("הלקוח ביקש להקדים");
    await waitFor(() => expect(api.postMessage).toHaveBeenCalled());
    expect(api.understand).not.toHaveBeenCalled();
    expect(api.postMessage.mock.calls[0][0]).toMatchObject({ kind: "note", audience: "worker", body: "הלקוח ביקש להקדים", payload: null });
    // A worker never reads the full status or the log.
    expect(api.listEvents).not.toHaveBeenCalled();
  });

  it("an empty cell asks for its own fact in the composer", async () => {
    show();
    const chips = await screen.findByRole("group", { name: "פרטים חסרים" });
    fireEvent.click(within(chips).getByRole("button", { name: "תאריך" }));
    expect((screen.getByRole("textbox", { name: "הודעה" }) as HTMLTextAreaElement).value).toBe("תאריך: ");
  });

  it("a closed project is read, not written", async () => {
    current = project({ status: "closed" });
    show();
    expect(await screen.findByText(/הפרויקט סגור/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "הודעה" })).toBeNull();
  });

  it("with no project chosen on a phone, the list is the screen", async () => {
    show("/projects/chat");
    const rail = await screen.findByRole("navigation", { name: "פרויקטים" });
    expect(await within(rail).findByText("אירוע חברה")).toBeTruthy();
    expect(within(rail).getByRole("link", { name: /פרויקט חדש/ }).getAttribute("href")).toBe("/projects/new");
    expect(screen.queryByRole("textbox", { name: "הודעה" })).toBeNull();
  });
});
