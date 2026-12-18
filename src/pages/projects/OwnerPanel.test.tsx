/**
 * The owner's "next step" (owner, 16.12.2026; inside the status card since 18.12.2026): one filled button for what
 * moves the project on, what holds a button back written beside it, hold and cancel away in the header's menu, and
 * one clear "send" when writing.
 *
 * "Continue with the answers" may carry free corrections the owner noticed on the way (owner, 15.12.2026):
 * optional; with none it just continues; with some, each goes out as a correction after the move.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Project, ProjectMessage } from "@/lib/projects/api";

const api = vi.hoisted(() => ({
  setStatus: vi.fn(async () => ({})),
  postMessage: vi.fn(async () => "c-1"),
  approveFinal: vi.fn(), attachFileToCorrection: vi.fn(async () => undefined), finalBlockers: vi.fn(async () => []),
  listApprovals: vi.fn(async () => []), listBuildFiles: vi.fn(async () => []), listBuildMails: vi.fn(async () => []),
  listBuilds: vi.fn(async () => []), listCorrectionFiles: vi.fn(async () => []), listEvents: vi.fn(async () => []),
  setMessageStatus: vi.fn(),
  bridgeStatus: vi.fn(async () => ({ on: false, changed_at: null, seen_at: null })),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("./FilesSection", () => ({
  addFileGetId: vi.fn(async () => ({ result: "added", fileId: "f1" })),
  OpenProduct: () => null,
  OfficeFilesSection: () => null,
}));
vi.mock("./MessagesSection", () => ({ QuestionsSection: () => null, questionsFor: () => [] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { OwnerNextStep, useOwnerDesk, type OwnerProps } from "./OwnerPanel";

const project = { id: "p1", code: "ST-TEST", status: "in_review", current_round: 4, row_version: 1, details: {} } as unknown as Project;

function Card(props: OwnerProps) {
  return <OwnerNextStep desk={useOwnerDesk(props)} />;
}

function show(messages: ProjectMessage[] = [], over: Partial<OwnerProps> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>
    <Card project={project} files={[]} messages={messages} missing={[]} unsent={0} onChanged={() => undefined} {...over} />
  </QueryClientProvider>);
}

describe("continue with the answers + free corrections", () => {
  beforeEach(() => { api.setStatus.mockClear(); api.postMessage.mockClear(); });

  it("continues with no correction when none is written", async () => {
    show();
    fireEvent.click(screen.getByText("המשך עם התשובות"));
    expect(screen.getByText(/עוד משהו לתקן\? לא חובה/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "המשך" }));
    await waitFor(() => expect(api.setStatus).toHaveBeenCalledWith(project, "ready_for_work", undefined));
    expect(api.postMessage).not.toHaveBeenCalled();
  });

  it("sends each written correction after the move, numbered after the earlier ones", async () => {
    const earlier = { id: "c0", kind: "correction", ref_code: "C1", body: "x", status: "done" } as unknown as ProjectMessage;
    show([earlier]);
    fireEvent.click(screen.getByText("המשך עם התשובות"));
    fireEvent.change(screen.getByPlaceholderText(/מה לתקן/), { target: { value: "להזיז את הברז" } });
    fireEvent.click(screen.getByRole("button", { name: "המשך עם התיקונים" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledTimes(1));
    expect(api.setStatus).toHaveBeenCalledWith(project, "ready_for_work", "להזיז את הברז");
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: "correction", body: "להזיז את הברז", refCode: "C2" }));
    expect(api.setStatus.mock.invocationCallOrder[0]).toBeLessThan(api.postMessage.mock.invocationCallOrder[0]);
  });
});

describe("the next step card", () => {
  beforeEach(() => { api.setStatus.mockClear(); api.postMessage.mockClear(); });

  it("keeps hold and cancel out of the daily buttons", () => {
    show();
    expect(screen.getByRole("button", { name: "הגרסה תקינה: להפיק קבצים סופיים" })).toBeTruthy();
    expect(screen.queryByText("השהיה")).toBeNull();
    expect(screen.queryByText("ביטול הפרויקט")).toBeNull();
  });

  it("sending to correction: one send button, closed until something is written; the X backs out without sending", async () => {
    show();
    fireEvent.click(screen.getByText("שליחה לתיקון"));
    const send = screen.getByRole("button", { name: "שליחת התיקון למשרד" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "ביטול" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "סגירה בלי לשלוח" }));
    expect(screen.getByText("שליחה לתיקון")).toBeTruthy();
    expect(api.setStatus).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("שליחה לתיקון"));
    fireEvent.change(screen.getByPlaceholderText(/מה לתקן/), { target: { value: "להזיז את השער" } });
    fireEvent.click(screen.getByRole("button", { name: "שליחת התיקון למשרד" }));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledTimes(1));
    expect(api.setStatus).toHaveBeenCalledWith(project, "corrections", "להזיז את השער");
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: "correction", body: "להזיז את השער", refCode: "C1" }));
  });

  it("the start of work is locked while a required detail is missing, and the list sits beside the button", () => {
    const submitted = { ...project, status: "submitted" } as Project;
    show([], { project: submitted, missing: ["יום / לילה"] });
    expect((screen.getByRole("button", { name: /אישור התחלת עבודה/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("חסר לפני שאפשר להתחיל לעבוד:")).toBeTruthy();
    expect(screen.getByText("יום / לילה")).toBeTruthy();
  });

  it("stays locked while what is missing is not known yet, and opens when nothing is", () => {
    const submitted = { ...project, status: "submitted" } as Project;
    const { unmount } = show([], { project: submitted, missing: null });
    expect((screen.getByRole("button", { name: /אישור התחלת עבודה/ }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    show([], { project: submitted, missing: [] });
    expect((screen.getByRole("button", { name: /אישור התחלת עבודה/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a final move closed by an open blocking question says why, under its button", () => {
    const q = { id: "q3", kind: "question", ref_code: "Q3", blocking: true, status: "open", audience: "owner", body: "?" } as unknown as ProjectMessage;
    show([q]);
    expect((screen.getByRole("button", { name: "הגרסה תקינה: להפיק קבצים סופיים" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/נפתח אחרי מענה על השאלה הפתוחה/).textContent).toMatch(/Q3/);
  });

  it("an approved job with Shemer CAD off says it will not start by itself", async () => {
    show([], { project: { ...project, status: "ready_for_work" } as Project });
    expect(await screen.findByText(/Shemer CAD כבוי/)).toBeTruthy();
  });

  it("a cancelled project offers nothing to press", () => {
    show([], { project: { ...project, status: "cancelled" } as Project });
    expect(screen.getByText(/נשאר לקריאה בלבד/)).toBeTruthy();
    expect(screen.queryAllByRole("button").length).toBe(0);
  });
});
