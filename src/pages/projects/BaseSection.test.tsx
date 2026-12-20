/**
 * The base plan's list (owner, 20.12.2026): the photo the site map saved leads back to the map. Its "סימון" opens the
 * map with every mark where it was, and its line counts the marks, not the files under it.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Project, ProjectFile } from "@/lib/projects/api";

vi.mock("@/lib/projects/api", () => ({
  cancelFile: vi.fn(), registerFile: vi.fn(), setDetails: vi.fn(), storageMode: vi.fn(async () => "local_only"),
}));
vi.mock("@/lib/projects/uploads", () => ({
  onResume: () => () => undefined, openLink: vi.fn(), retryUpload: vi.fn(), startUploads: vi.fn(), useUploads: () => new Map(),
}));
vi.mock("@/lib/projects/files", () => ({
  dataUrlToBlob: vi.fn(), forgetLocal: vi.fn(), keepLocal: vi.fn(), localFiles: vi.fn(async () => []), markShared: vi.fn(),
  sendToOffice: vi.fn(), sha256: vi.fn(), uuid: () => "id",
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/PhotoEditor", () => ({ PhotoEditor: () => <p>עורך התמונה</p> }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("./shared", async (orig) => ({
  ...(await orig<typeof import("./shared")>()),
  useProjectsAccess: () => ({ isLoading: false, data: { isOwner: false, allowed: true, canCreate: true } }),
}));

import { BaseSection } from "./FilesSection";

const project = { id: "p", code: "EV-2026-0005", title: "פורים", type_code: "mass_event", status: "draft", row_version: 3, details: {} } as unknown as Project;
const file = (over: Partial<ProjectFile> & { id: string }): ProjectFile => ({
  project_id: "p", round_no: 1, role: "aerial", parent_file_id: null, markup_version: null, original_name: `${over.id}.jpg`,
  mime_type: "image/jpeg", size_bytes: 1000, sha256: "x", transfer_state: "declared", uploaded_by: "u1", storage_path: null,
  note: null, created_at: "2026-12-20T10:00:00Z", ...over,
} as ProjectFile);
const map = [
  file({ id: "a1", original_name: "govmap-EV-2026-0005.jpg" }),
  file({ id: "m1", role: "markup_png", parent_file_id: "a1", markup_version: 1, note: "סימון שטח על תצלום govmap" }),
  file({ id: "j1", role: "markup_json", parent_file_id: "a1", markup_version: 1, original_name: "x.json", note: "1 סימונים עם קואורדינטות ITM" }),
];

function show(files: ProjectFile[], props: Partial<Parameters<typeof BaseSection>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenMap = vi.fn();
  render(<QueryClientProvider client={qc}><BaseSection project={project} files={files} canAdd onChanged={() => undefined} onOpenMap={onOpenMap} {...props} /></QueryClientProvider>);
  return onOpenMap;
}
const row = (name: string) => screen.getByText(name).closest("li")!;

describe("a photo the site map saved, in the base plan's list", () => {
  it("its 'סימון' goes back to the map, even when the photo itself is not on this phone", () => {
    const onOpenMap = show(map);
    expect(within(row("govmap-EV-2026-0005.jpg")).getByText("סימון אחד במפה")).toBeTruthy();
    fireEvent.click(within(row("govmap-EV-2026-0005.jpg")).getByRole("button", { name: "סימון" }));
    expect(onOpenMap).toHaveBeenCalledWith("a1");
  });

  it("a photo with no saved map keeps the plain count and no way to a map", () => {
    const onOpenMap = show([map[0], file({ id: "m9", role: "markup_png", parent_file_id: "a1", markup_version: 1, note: "עמוד 1" })]);
    expect(within(row("govmap-EV-2026-0005.jpg")).getByText("1 סימונים עליה")).toBeTruthy();
    expect(within(row("govmap-EV-2026-0005.jpg")).queryByRole("button", { name: "סימון" })).toBeNull();
    expect(onOpenMap).not.toHaveBeenCalled();
  });

  it("a project that takes no more files shows the count and no button", () => {
    show(map, { canAdd: false });
    expect(within(row("govmap-EV-2026-0005.jpg")).getByText("סימון אחד במפה")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "סימון" })).toBeNull();
  });
});
