/**
 * Stage 5a (6.12.2026): every question reaches the owner first; he may pass one on to the worker.
 * The worker's answer comes back under the owner's question, which stays open until the owner answers it.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Project, ProjectMessage } from "@/lib/projects/api";

const api = vi.hoisted(() => ({
  cancelFile: vi.fn(async () => undefined),
  postMessage: vi.fn(async () => "fw-1"),
  attachFileToAnswer: vi.fn(async () => undefined),
  listAnswerFiles: vi.fn(async () => [] as { message_id: string; file_id: string; linked_at: string }[]),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("./FilesSection", () => ({
  addFileGetId: vi.fn(), markupName: () => "x.jpg",
  useBaseMarkup: () => ({ open: vi.fn(), canMark: () => true, busyId: null, ui: null, refreshLocal: async () => undefined }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { QuestionsSection } from "./MessagesSection";

const project = { id: "p1", code: "EV-TEST", status: "in_review" } as unknown as Project;
const q = (o: Partial<ProjectMessage>) => ({
  project_id: "p1", kind: "question", audience: "owner", ref_code: null, blocking: false, answer_type: "text",
  payload: null, status: "open", parent_id: null, ...o,
}) as unknown as ProjectMessage;
const owners = q({ id: "q1", ref_code: "Q1", body: "כמה תאי שירותים לשרטט?", blocking: true, payload: { why_he: "לא ממציאים" } });

function show(messages: ProjectMessage[], isOwner = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <QuestionsSection project={project} messages={messages} files={[]} isOwner={isOwner} onChanged={() => undefined} />
    </QueryClientProvider>,
  );
}

describe("passing a question on to the worker (5a)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("the owner passes his question on, after editing the text", async () => {
    show([owners]);
    fireEvent.click(screen.getByText("העבר לעובד"));
    const box = screen.getByDisplayValue("כמה תאי שירותים לשרטט?");
    fireEvent.change(box, { target: { value: "כמה תאי שירותים יוצבו?" } });
    fireEvent.click(screen.getByText("שליחה לעובד"));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      kind: "question", audience: "worker", parent: "q1", body: "כמה תאי שירותים יוצבו?", answerType: "text",
    })));
    const sent = (api.postMessage.mock.calls[0] as unknown[])[0] as { blocking?: boolean; refCode?: string };
    expect(sent.blocking).toBeFalsy();
    expect(sent.refCode).toBeUndefined();
  });

  it("an internal word is refused before sending", async () => {
    show([owners]);
    fireEvent.click(screen.getByText("העבר לעובד"));
    fireEvent.change(screen.getByDisplayValue("כמה תאי שירותים לשרטט?"), { target: { value: "Claude שואל" } });
    fireEvent.click(screen.getByText("שליחה לעובד"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(api.postMessage).not.toHaveBeenCalled();
  });

  it("the worker's answer shows under the owner's question, which stays open for his own answer", () => {
    const fw = q({ id: "w1", audience: "worker", parent_id: "q1", body: "כמה תאי שירותים יוצבו?", status: "answered" });
    const ans = { id: "a1", kind: "answer", parent_id: "w1", audience: "worker", body: "6 תאים", status: "open" } as unknown as ProjectMessage;
    show([owners, fw, ans]);
    expect(screen.getByText("6 תאים")).toBeTruthy();
    expect(screen.getByText(/העובד ענה/)).toBeTruthy();
    expect(screen.getAllByText("כמה תאי שירותים יוצבו?")).toHaveLength(1);   // not listed twice
    expect(screen.getByText("העבר לעובד")).toBeTruthy();                      // may ask again
  });

  it("no second hand-over while the worker has not answered", () => {
    const fw = q({ id: "w1", audience: "worker", parent_id: "q1", body: "נוסח לעובד" });
    show([owners, fw]);
    expect(screen.getByText(/ממתין לתשובה/)).toBeTruthy();
    expect(screen.queryByText("העבר לעובד")).toBeNull();
  });

  it("the worker sees only the passed-on question, and no hand-over button", () => {
    const fw = q({ id: "w1", audience: "worker", parent_id: "q1", body: "נוסח לעובד" });
    show([fw], false);
    expect(screen.getByText("נוסח לעובד")).toBeTruthy();
    expect(screen.queryByText("העבר לעובד")).toBeNull();
  });
});
