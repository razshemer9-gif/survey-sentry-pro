/**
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
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("./FilesSection", () => ({ addFileGetId: vi.fn(async () => ({ result: "added", fileId: "f1" })) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { OwnerPanel } from "./OwnerPanel";

const project = { id: "p1", code: "ST-TEST", status: "in_review", current_round: 4, row_version: 1, details: {} } as unknown as Project;

function show(messages: ProjectMessage[] = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>
    <OwnerPanel project={project} files={[]} messages={messages} missing={[]} unsent={0} onChanged={() => undefined} />
  </QueryClientProvider>);
}

describe("continue with the answers + free corrections", () => {
  beforeEach(() => { api.setStatus.mockClear(); api.postMessage.mockClear(); });

  it("continues with no correction when none is written", async () => {
    show();
    fireEvent.click(screen.getByText("המשך עם התשובות"));
    expect(screen.getByText(/ראית עוד משהו לתקן/)).toBeTruthy();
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
