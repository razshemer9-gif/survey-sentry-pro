import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Project, ProjectFile } from "@/lib/projects/api";
import { marksFile, type Mark, type PhotoFrame } from "@/lib/projects/siteMarks";
import { frameFor } from "@/lib/projects/siteMap";

/**
 * Owner, 20.12.2026: "I pressed save by mistake and now I cannot go back and mark the rest." Saving is not the end
 * of the map: it opens again on the same photo with every mark, and the next save goes on the same photo.
 */

const h = vi.hoisted(() => ({
  listFiles: vi.fn(), cancelFile: vi.fn(), localFiles: vi.fn(), forgetLocal: vi.fn(), openLink: vi.fn(),
  addFileGetId: vi.fn(), fetchPhoto: vi.fn(), fetchPhotoFrame: vi.fn(), toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), message: vi.fn() }),
}));

vi.mock("@/lib/projects/api", () => ({ listFiles: h.listFiles, cancelFile: h.cancelFile, ProjectsError: class extends Error {} }));
vi.mock("@/lib/projects/files", () => ({ localFiles: h.localFiles, forgetLocal: h.forgetLocal }));
vi.mock("@/lib/projects/uploads", () => ({ openLink: h.openLink }));
vi.mock("./FilesSection", () => ({ addFileGetId: h.addFileGetId }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/projects/siteDraw", () => ({ drawMarks: () => undefined }));
vi.mock("@/lib/projects/siteMap", async (orig) => ({
  ...(await orig<typeof import("@/lib/projects/siteMap")>()),
  fetchPhoto: h.fetchPhoto, fetchPhotoFrame: h.fetchPhotoFrame,
  myPlace: async () => ({ at: { lat: 31.94, lon: 34.83 }, accuracy: 8 }),
}));
// The board itself has its own tests. Here it only shows what it was given and passes the three presses on.
vi.mock("./SiteBoard", () => ({
  SiteBoard: (p: { marks: Mark[]; setMarks: (m: Mark[]) => void; onBack: () => void; onSave: () => Promise<void>; photo: { frame: PhotoFrame };
    onRange: (m: number) => void; ranging: boolean }) => (
    <div>
      <p data-testid="board">{p.marks.map((m) => m.kind).join(",") || "ריק"}</p>
      <p data-testid="frame">{p.photo.frame.x0}/{p.photo.frame.y0}/{p.photo.frame.z}</p>
      <p data-testid="first-point">{p.marks[0] ? `${Math.round(p.marks[0].px[0].x)},${Math.round(p.marks[0].px[0].y)}` : ""}</p>
      {p.ranging && <p>מביא תצלום</p>}
      <button onClick={() => p.onRange(300)}>300 מ' מסביב</button>
      <button onClick={() => p.onRange(75)}>75 מ' מסביב</button>
      <button onClick={() => p.onRange(150)}>150 מ' מסביב</button>
      <button onClick={() => p.setMarks([...p.marks, { id: "far", kind: "exit", px: [{ x: 5, y: 5 }] }])}>יציאה בקצה</button>
      <button onClick={() => p.setMarks([...p.marks, { id: `n${p.marks.length}`, kind: "exit", px: [{ x: 300, y: 100 }], text: "2" }])}>עוד יציאה</button>
      <button onClick={() => p.setMarks([])}>מחיקת הכל</button>
      <button onClick={p.onBack}>מקום אחר</button>
      <button onClick={() => void p.onSave().catch((e: Error) => h.toast.error(e.message))}>שמירה</button>
    </div>
  ),
}));

import { SiteMapper } from "./SiteMapper";

const project = { id: "p", code: "EV-2026-0005", title: "פורים", type_code: "mass_event", status: "draft", row_version: 3, expected_attendance: 3000, details: {}, site_address: null } as unknown as Project;
// A real frame: 150 m round a point, as the app makes it. The other reaches are worked out from the same point.
const AT = { lat: 31.94, lon: 34.83 };
const frame: PhotoFrame = {
  provider: "govmap", layer: "orto", ...frameFor(AT, 150, 19),
  centre: { ...AT, E: 184210, N: 649573 }, locatedBy: "gps", gpsAccuracyM: 8, query: null,
};
const contour: Mark = { id: "c1", kind: "contour", px: [{ x: 400, y: 400 }, { x: 800, y: 410 }, { x: 780, y: 800 }, { x: 420, y: 790 }] };
const exit: Mark = { id: "e1", kind: "exit", px: [{ x: 300, y: 100 }], text: "1.8" };

const file = (over: Partial<ProjectFile> & { id: string }): ProjectFile => ({
  project_id: "p", round_no: 1, role: "aerial", parent_file_id: null, markup_version: null, original_name: `${over.id}.jpg`,
  mime_type: "image/jpeg", size_bytes: 1000, sha256: "x", transfer_state: "declared", uploaded_by: "u", storage_path: null,
  note: null, created_at: "2026-12-20T10:00:00Z", ...over,
} as ProjectFile);
const aerial = file({ id: "a1", original_name: "govmap-EV-2026-0005-202612201000.jpg" });
const picture = file({ id: "m1", role: "markup_png", parent_file_id: "a1", markup_version: 1, note: "סימון שטח על תצלום govmap" });
const json = file({ id: "j1", role: "markup_json", parent_file_id: "a1", markup_version: 1, original_name: "x.json", note: "1 סימונים עם קואורדינטות ITM" });

const bytes = (marks: Mark[]) => JSON.stringify(marksFile({
  project: { id: "p", code: "EV-2026-0005", type_code: "mass_event", title: "פורים" },
  frame, marks, toItm: (p) => ({ E: 184000 + p.x * frame.mpp, N: 649800 - p.y * frame.mpp }),
  toWgs: (p) => ({ lat: 31.94 - p.y * 1e-6, lon: 34.83 + p.x * 1e-6 }), facts: {}, by: "u", photoName: aerial.original_name,
}));
/** A file's copy on this phone, as the app keeps it. */
const onPhone = (id: string, text: string) => ({ id, projectId: "p", name: "x.json", mime: "application/json", sha256: "s", savedAt: 1, blob: { text: async () => text } as unknown as Blob });

const onClose = vi.fn();
const onSaved = vi.fn();
function open(props: { resume?: string } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><SiteMapper project={project} userId="u" onClose={onClose} onSaved={onSaved} {...props} /></QueryClientProvider>);
}
const added = () => h.addFileGetId.mock.calls.map((c) => ({ name: c[2] as string, role: c[3] as string, ...(c[4] as { parentId?: string; version?: number; note?: string }) }));

const restore: Array<() => void> = [];
beforeAll(() => {
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  const gc = HTMLCanvasElement.prototype.getContext;
  const tb = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as typeof gc;
  HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(new Blob(["jpg"], { type: "image/jpeg" })); };
  restore.push(() => { HTMLCanvasElement.prototype.getContext = gc; HTMLCanvasElement.prototype.toBlob = tb; });
});
afterAll(() => restore.forEach((f) => f()));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  const photo = (f: PhotoFrame) => ({ canvas: document.createElement("canvas"), frame: f, missing: 0, total: 16 });
  h.fetchPhotoFrame.mockImplementation(async (f: PhotoFrame) => photo(f));
  // A photo by place and reach: its frame is the real one for that reach.
  h.fetchPhoto.mockImplementation(async (at: { lat: number; lon: number }, r: number, z: number) => photo({ ...frame, ...frameFor(at, r, z) }));
  h.listFiles.mockResolvedValue([aerial, picture, json]);
  h.localFiles.mockResolvedValue([onPhone("j1", bytes([contour]))]);
  h.forgetLocal.mockResolvedValue(undefined);
  h.cancelFile.mockResolvedValue(undefined);
  let n = 0;
  h.addFileGetId.mockImplementation(async () => ({ result: "added", fileId: `new${++n}` }));
});

describe("going back to a map that was saved", () => {
  it("opens straight on the same photo with the marks that were saved", async () => {
    open();
    expect(await screen.findByTestId("board")).toHaveTextContent("contour");
    expect(screen.getByTestId("frame")).toHaveTextContent(`${frame.x0}/${frame.y0}/19`);
    expect(h.fetchPhotoFrame.mock.calls[0][0]).toEqual(frame);
    expect(h.fetchPhoto).not.toHaveBeenCalled();
  });

  it("saving with nothing changed adds no file and removes none", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.addFileGetId).not.toHaveBeenCalled();
    expect(h.cancelFile).not.toHaveBeenCalled();
    expect(h.toast.message).toHaveBeenCalledWith("אין שינוי: הסימון כבר שמור");
  });

  it("more marks, saved: the next version on the same photo, no second photo, and the replaced version goes", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("עוד יציאה"));
    expect(screen.getByTestId("board")).toHaveTextContent("contour,exit");
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());

    const files = added();
    expect(files.map((f) => f.role)).toEqual(["markup_png", "markup_json"]);
    for (const f of files) expect(f).toMatchObject({ parentId: "a1", version: 2 });
    expect(files[0].name).toBe("govmap-EV-2026-0005-202612201000-סימון-2.jpg");
    expect(files[1].note).toMatch(/^2 סימונים עם קואורדינטות ITM · גרסה 2/);
    expect(h.cancelFile.mock.calls.map((c) => c[0]).sort()).toEqual(["j1", "m1"]);
    expect(h.forgetLocal.mock.calls.map((c) => c[0]).sort()).toEqual(["j1", "m1"]);
    expect(localStorage.getItem("shemer-sitemap-draft-p")).toBeNull();
  });

  it("a version the office already has stays; the new one is still saved", async () => {
    h.cancelFile.mockRejectedValue(new Error("הקובץ כבר במשרד"));
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("עוד יציאה"));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(added().map((f) => f.version)).toEqual([2, 2]);
    expect(h.forgetLocal).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith("הסימון עודכן בפרויקט");
  });

  it("a save is never undone by its own clean-up: a file the project says it already has is not removed", async () => {
    h.addFileGetId.mockImplementation(async (_p, _b, _n, role: string) => ({ result: "duplicate", fileId: role === "markup_json" ? "j1" : "m1" }));
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("עוד יציאה"));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(h.cancelFile).not.toHaveBeenCalled();
  });

  it("a save that did not go in leaves the saved map alone and keeps the work on the phone", async () => {
    h.addFileGetId.mockImplementation(async (_p, _b, _n, role: string) => (role === "markup_json" ? { result: "refused" } : { result: "added", fileId: "m2" }));
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("עוד יציאה"));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("הסימון לא נשמר"));
    expect(h.cancelFile).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem("shemer-sitemap-draft-p")!).marks).toHaveLength(2);
  });

  it("work that was not saved comes first, on the map it continues", async () => {
    localStorage.setItem("shemer-sitemap-draft-p", JSON.stringify({ frame, marks: [contour, exit], savedAt: 5, from: "a1" }));
    open();
    expect(await screen.findByTestId("board")).toHaveTextContent("contour,exit");
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(added().map((f) => [f.role, f.parentId, f.version])).toEqual([["markup_png", "a1", 2], ["markup_json", "a1", 2]]);
  });

  it("the phone has no copy but the cloud still does: the map opens from the cloud", async () => {
    h.localFiles.mockResolvedValue([]);
    h.listFiles.mockResolvedValue([aerial, picture, { ...json, storage_path: "p/j1" }]);
    h.openLink.mockResolvedValue("https://files.example/j1");
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => JSON.parse(bytes([contour, exit])) }));
    vi.stubGlobal("fetch", fetchMock);
    open();
    expect(await screen.findByTestId("board")).toHaveTextContent("contour,exit");
    expect(fetchMock).toHaveBeenCalledWith("https://files.example/j1");
    vi.unstubAllGlobals();
  });

  it("no copy anywhere: says so, and offers a new map", async () => {
    h.localFiles.mockResolvedValue([]);
    open();
    expect(await screen.findByText("המיקום שלי עכשיו")).toBeInTheDocument();
    expect(h.toast.error).toHaveBeenCalledWith(expect.stringMatching(/לא שמורים בטלפון הזה/));
    expect(screen.getByText("להמשיך את המפה השמורה")).toBeInTheDocument();
  });

  it("the press on one photo's own marking opens that map, not the newest", async () => {
    const a2 = file({ id: "a2", original_name: "govmap-2.jpg", created_at: "2026-12-21T10:00:00Z" });
    const j2 = file({ id: "j2", role: "markup_json", parent_file_id: "a2", markup_version: 1, created_at: "2026-12-21T10:00:00Z", note: "2 סימונים עם קואורדינטות ITM" });
    h.listFiles.mockResolvedValue([aerial, picture, json, a2, j2]);
    h.localFiles.mockResolvedValue([onPhone("j1", bytes([contour])), onPhone("j2", bytes([contour, exit]))]);
    open({ resume: "a1" });
    expect(await screen.findByTestId("board")).toHaveTextContent(/^contour$/);
  });
});

// Owner, 20.12.2026: "sometimes I do not know what distance I want": it is changed on the photo, marks kept.
describe("how far the photo reaches, changed on the photo", () => {
  const wide = frameFor(AT, 300, 18);

  it("a wider photo of the same place comes in and every mark stays on its spot on the ground", async () => {
    h.listFiles.mockResolvedValue([]);
    open();
    fireEvent.click(await screen.findByText("המיקום שלי עכשיו"));
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("יציאה בקצה"));
    expect(screen.getByTestId("first-point")).toHaveTextContent("5,5");
    fireEvent.click(screen.getByText("300 מ' מסביב"));
    await waitFor(() => expect(screen.getByTestId("frame")).toHaveTextContent(`${wide.x0}/${wide.y0}/18`));
    expect(h.fetchPhoto.mock.calls[1].slice(0, 3)).toEqual([AT, 300, 18]);
    // (x0 + 5) at zoom 19 is half of it at zoom 18
    const x = Math.round((frame.x0 + 5) / 2 - wide.x0), y = Math.round((frame.y0 + 5) / 2 - wide.y0);
    expect(screen.getByTestId("first-point")).toHaveTextContent(`${x},${y}`);

    // Saved: the photo that is on the board, and the marks on it.
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(added().map((f) => f.role)).toEqual(["aerial", "markup_png", "markup_json"]);
  });

  it("a narrower photo that would leave a mark outside is not taken", async () => {
    h.listFiles.mockResolvedValue([]);
    open();
    fireEvent.click(await screen.findByText("המיקום שלי עכשיו"));
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("יציאה בקצה"));
    fireEvent.click(screen.getByText("75 מ' מסביב"));
    expect(h.toast.error).toHaveBeenCalledWith("יש סימונים רחוקים יותר מ-75 מ'. התצלום נשאר כמו שהוא.");
    expect(h.fetchPhoto).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("frame")).toHaveTextContent(`${frame.x0}/${frame.y0}/19`);
  });

  it("a photo that does not arrive changes nothing", async () => {
    h.listFiles.mockResolvedValue([]);
    open();
    fireEvent.click(await screen.findByText("המיקום שלי עכשיו"));
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("יציאה בקצה"));
    h.fetchPhoto.mockRejectedValueOnce(new Error("אין קליטה"));
    fireEvent.click(screen.getByText("300 מ' מסביב"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(expect.stringMatching(/^לא הצלחתי להביא תצלום/)));
    expect(screen.getByTestId("frame")).toHaveTextContent(`${frame.x0}/${frame.y0}/19`);
    expect(screen.getByTestId("first-point")).toHaveTextContent("5,5");
    expect(screen.queryByText("מביא תצלום")).toBeNull();
  });

  it("on a saved map: the wider photo is saved as the map's photo, and the old photo and its marks go", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("300 מ' מסביב"));
    await waitFor(() => expect(screen.getByTestId("frame")).toHaveTextContent(`${wide.x0}/${wide.y0}/18`));
    expect(JSON.parse(localStorage.getItem("shemer-sitemap-draft-p")!)).toMatchObject({ from: "a1", moved: true });
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const files = added();
    expect(files.map((f) => [f.role, f.version ?? null])).toEqual([["aerial", null], ["markup_png", 1], ["markup_json", 1]]);
    expect(files[1].parentId).toBe("new1"); // on the new photo, not on the old one
    expect(h.cancelFile.mock.calls.map((c) => c[0])).toEqual(["j1", "m1", "a1"]); // the marks first: a photo with marks on it cannot go
    expect(h.toast.message).not.toHaveBeenCalledWith("התצלום הקודם נשאר בפרויקט");
  });

  it("on a saved map: back to the reach it was saved with, nothing changed, nothing is saved again", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("300 מ' מסביב"));
    await waitFor(() => expect(screen.getByTestId("frame")).toHaveTextContent(`${wide.x0}/${wide.y0}/18`));
    fireEvent.click(screen.getByText("150 מ' מסביב"));
    await waitFor(() => expect(screen.getByTestId("frame")).toHaveTextContent(`${frame.x0}/${frame.y0}/19`));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.addFileGetId).not.toHaveBeenCalled();
    expect(h.cancelFile).not.toHaveBeenCalled();
  });

  it("the old photo is already at the office: it stays, and the worker is told", async () => {
    h.cancelFile.mockImplementation(async (id: string) => { if (id === "a1") throw new Error("הקובץ כבר במשרד"); });
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("300 מ' מסביב"));
    await waitFor(() => expect(screen.getByTestId("frame")).toHaveTextContent(`${wide.x0}/${wide.y0}/18`));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(h.toast.message).toHaveBeenCalledWith("התצלום הקודם נשאר בפרויקט");
  });
});

describe("the list of files is slow", () => {
  it("waits a moment for it, then opens from what the phone knows; the saved map shows up when the list arrives", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let arrive: (f: ProjectFile[]) => void = () => undefined;
    h.listFiles.mockReturnValue(new Promise<ProjectFile[]>((r) => { arrive = r; }));
    open();
    expect(screen.getByText("פותח את מפת האתר…")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(2900); });
    expect(screen.getByText("פותח את מפת האתר…")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(await screen.findByText("המיקום שלי עכשיו")).toBeInTheDocument();
    expect(screen.queryByText("להמשיך את המפה השמורה")).toBeNull();
    await act(async () => { arrive([aerial, picture, json]); });
    expect(await screen.findByText("להמשיך את המפה השמורה")).toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("a new map is still one press away", () => {
  it("'another place' lists the saved map and the way to a new one; a new place saves a new photo", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("מקום אחר"));
    expect(screen.getByText("להמשיך את המפה השמורה")).toBeInTheDocument();
    expect(screen.getByText(/סימון אחד/)).toBeInTheDocument();
    expect(screen.getByText("מפה חדשה, במקום אחר")).toBeInTheDocument();

    // No "how far round" to answer first: the photo comes at the type's usual reach (an event: 150 m).
    expect(screen.queryByText("כמה שטח מסביב")).toBeNull();
    fireEvent.click(screen.getByText("המיקום שלי עכשיו"));
    expect(await screen.findByTestId("board")).toHaveTextContent("ריק");
    expect(h.fetchPhoto.mock.calls[0].slice(0, 3)).toEqual([AT, 150, 19]);
    fireEvent.click(screen.getByText("עוד יציאה"));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(added().map((f) => [f.role, f.version ?? null])).toEqual([["aerial", null], ["markup_png", 1], ["markup_json", 1]]);
    expect(h.cancelFile).not.toHaveBeenCalled();
  });

  it("from the list, the saved map opens again", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("מקום אחר"));
    fireEvent.click(screen.getByText("להמשיך את המפה השמורה"));
    expect(await screen.findByTestId("board")).toHaveTextContent("contour");
  });

  it("a project with no map starts from 'where is the place'", async () => {
    h.listFiles.mockResolvedValue([]);
    open();
    expect(await screen.findByText("המיקום שלי עכשיו")).toBeInTheDocument();
    expect(screen.queryByText("להמשיך את המפה השמורה")).toBeNull();
    expect(screen.queryByText("מפה חדשה, במקום אחר")).toBeNull();
  });

  it("every mark removed and saved: the marks leave the project, the photo stays", async () => {
    open();
    await screen.findByTestId("board");
    fireEvent.click(screen.getByText("מחיקת הכל"));
    fireEvent.click(screen.getByText("שמירה"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(h.addFileGetId).not.toHaveBeenCalled();
    expect(h.cancelFile.mock.calls.map((c) => c[0]).sort()).toEqual(["j1", "m1"]);
    expect(h.toast.success).toHaveBeenCalledWith("הסימונים הוסרו. התצלום נשאר בתוכנית הבסיס");
  });
});
