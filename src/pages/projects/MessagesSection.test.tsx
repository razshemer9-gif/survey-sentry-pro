/**
 * Stage 4e: a question can be answered with text, a photo or a marking on the base plan.
 * The files are declared first (while the question is open), then the answer is sent, then each file is linked.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Project, ProjectFile, ProjectMessage } from "@/lib/projects/api";

const api = vi.hoisted(() => ({
  cancelFile: vi.fn(async () => undefined),
  postMessage: vi.fn(async () => "answer-1"),
  attachFileToAnswer: vi.fn(async () => undefined),
  listAnswerFiles: vi.fn(async () => [] as { message_id: string; file_id: string; linked_at: string }[]),
}));
vi.mock("@/lib/projects/api", () => api);

const files = vi.hoisted(() => ({
  addFileGetId: vi.fn(async () => ({ result: "added", fileId: "photo-1" })),
  markOpen: vi.fn(),
}));
vi.mock("./FilesSection", () => ({
  addFileGetId: files.addFileGetId,
  markupName: () => "base-תשובה-Q1-1.jpg",
  useBaseMarkup: () => ({ open: files.markOpen, canMark: () => true, busyId: null, ui: null, refreshLocal: async () => undefined }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { QuestionsSection } from "./MessagesSection";

const project = { id: "p1", code: "EV-TEST", status: "waiting_answers" } as unknown as Project;
const base = { id: "b1", role: "base", original_name: "base.pdf", mime_type: "application/pdf", transfer_state: "declared" } as unknown as ProjectFile;
const question = {
  id: "q1", project_id: "p1", kind: "question", audience: "worker", ref_code: "Q1", body: "סמנו את שער הכניסה",
  blocking: true, answer_type: "mark", payload: null, status: "open", parent_id: null,
} as unknown as ProjectMessage;

function show(messages: ProjectMessage[], projectFiles: ProjectFile[] = [base]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <QuestionsSection project={project} messages={messages} files={projectFiles} isOwner={false} onChanged={() => undefined} />
    </QueryClientProvider>,
  );
}

describe("answering a question with a photo or a marking (4e)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("offers a photo and a marking on the base plan, and sending needs something", () => {
    show([question]);
    expect(screen.getByText("צילום")).toBeTruthy();
    fireEvent.click(screen.getByText("סימון על התוכנית"));
    expect(files.markOpen).toHaveBeenCalledWith(base);
    expect((screen.getByText("שליחה").closest("button") as HTMLButtonElement).disabled).toBe(true);
  });

  // Android opens the gallery alone unless the camera is asked for by name.
  it("opens the camera from one button and the gallery from the other, a plan to mark or not", () => {
    for (const projectFiles of [[base], []]) {
      const { container, unmount } = show([question], projectFiles);
      const [camera, gallery] = [...container.querySelectorAll<HTMLInputElement>('input[type="file"]')];
      expect(camera.getAttribute("capture")).toBe("environment");
      expect(gallery.hasAttribute("capture")).toBe(false);
      const opened = [vi.spyOn(camera, "click"), vi.spyOn(gallery, "click")];
      fireEvent.click(screen.getByText("צילום"));
      expect(opened.map((o) => o.mock.calls.length)).toEqual([1, 0]);
      fireEvent.click(screen.getByText("מהגלריה"));
      expect(opened.map((o) => o.mock.calls.length)).toEqual([1, 1]);
      unmount();
    }
  });

  it("a photo alone is an answer: file declared first, answer sent, then the file linked", async () => {
    const { container } = show([question]);
    const input = container.querySelector('input[type="file"][accept="image/*"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "gate.jpg", { type: "image/jpeg" })] } });
    await screen.findByText("gate.jpg");
    expect(files.addFileGetId).toHaveBeenCalledWith(project, expect.any(File), "gate.jpg", "answer_attachment");

    fireEvent.click(screen.getByText("שליחה"));
    await waitFor(() => expect(api.attachFileToAnswer).toHaveBeenCalledWith("photo-1", "answer-1"));
    expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      kind: "answer", parent: "q1", answerType: "mark", body: "ראו את הקובץ המצורף", payload: { files: 1, file_ids: ["photo-1"] },
    }));
  });

  it("the worker can always say he does not know", async () => {
    show([question]);
    fireEvent.click(screen.getByText("לא ידוע"));
    await waitFor(() => expect(api.postMessage).toHaveBeenCalledWith(expect.objectContaining({ body: "לא ידוע", answerType: "unknown" })));
    expect(api.attachFileToAnswer).not.toHaveBeenCalled();
  });

  it("the files sent with an answer are listed under it", async () => {
    api.listAnswerFiles.mockResolvedValueOnce([{ message_id: "a1", file_id: "f9", linked_at: "2026-12-05T10:00:00Z" }]);
    const answered = { ...question, status: "answered" } as ProjectMessage;
    const answer = { id: "a1", kind: "answer", parent_id: "q1", audience: "worker", body: "ראו את הקובץ המצורף", answer_type: "mark" } as unknown as ProjectMessage;
    const photo = { id: "f9", role: "answer_attachment", original_name: "gate.jpg", transfer_state: "received_verified" } as unknown as ProjectFile;
    show([answered, answer], [base, photo]);
    expect(await screen.findByText(/gate\.jpg/)).toBeTruthy();
    expect(screen.getByText(/התקבל במשרד/)).toBeTruthy();
    expect(screen.queryByText("צילום")).toBeNull();  // answered: no more files
  });
});
