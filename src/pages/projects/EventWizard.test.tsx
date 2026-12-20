/**
 * The event form as a wizard (owner, 7.12.2026): only the screens that apply,
 * a save on every move, back to the same screen. No summary screen (owner,
 * 18.12.2026): the last screen ends with "סיום", back to the project's page.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { EventDetails, Project } from "@/lib/projects/api";
import { categoryStatus, nearestStep, stepStatus, wizardSteps } from "@/lib/projects/wizard";

const api = vi.hoisted(() => ({
  getProject: vi.fn(),
  listFiles: vi.fn(async () => []),
  listParties: vi.fn(async () => []),
  listPartyIds: vi.fn(async () => []),
  missingEssentials: vi.fn(async () => [] as string[]),
  finalMissing: vi.fn(async () => [] as string[]),
  removeParty: vi.fn(async () => undefined),
  setDetails: vi.fn(async (p: Project, d: EventDetails) => ({ ...p, details: d, row_version: p.row_version + 1 })),
  setParty: vi.fn(async () => "party-1"),
  setPartyId: vi.fn(async () => undefined),
  setStatus: vi.fn(async (p: Project) => p),
  updateDetails: vi.fn(async (p: Project, b: Partial<Project>) => ({ ...p, ...b, row_version: p.row_version + 1 })),
}));
vi.mock("@/lib/projects/api", () => api);
vi.mock("@/lib/projects/files", () => ({ uuid: () => "00000000-0000-4000-8000-000000000001" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("./FilesSection", () => ({
  BaseSection: ({ onOpenMap }: { onOpenMap?: (id: string) => void }) => (
    <div>תוכנית בסיס כאן<button onClick={() => onOpenMap?.("a1")}>סימון על התצלום</button></div>
  ),
  InstructionsSection: () => <div>הוראות כאן</div>,
  DocsSection: () => <div>מסמכים כאן</div>,
  unsentCount: () => 0,
  useAutoUpload: () => "local_only",
}));
vi.mock("./SiteMapper", () => ({ SiteMapper: ({ resume }: { resume?: string }) => <p>מפת האתר פתוחה: {resume ?? "האחרונה"}</p> }));
vi.mock("./shared", async (orig) => ({
  ...(await orig<typeof import("./shared")>()),
  useProjectsAccess: () => ({ isLoading: false, data: { isOwner: false, allowed: true, canCreate: true } }),
}));

import EventWizard from "./EventWizard";

const BASE = { title: "פסטיבל", site_address: "הרצל 1, אזור", event_date: "2027-06-01", expected_attendance: 3000, notes: null };

function project(details: EventDetails, extra: Partial<Project> = {}): Project {
  return {
    id: "p1", code: "EV-1", type_code: "mass_event", ...BASE, details, status: "draft", status_before_hold: null,
    current_round: 0, row_version: 5, created_by: "u1", created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-07T10:00:00Z", ...extra,
  } as Project;
}

function open(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[url]}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/projects/:id/form" element={<EventWizard />} />
          <Route path="/projects/:id" element={<p>עמוד הפרויקט</p>} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("wizard screens", () => {
  it("asks only what the products ordered need", () => {
    const plan = wizardSteps({ form: 2, products: { plan: true } }, 3000).map((s) => s.id);
    expect(plan).toEqual(expect.arrayContaining(["base", "instructions", "placements"]));
    expect(plan).not.toContain("docs");
    expect(plan).not.toContain("party:licensee");
    const binder = wizardSteps({ form: 2, products: { binder: true } }, 3000).map((s) => s.id);
    expect(binder).toContain("docs");
    expect(binder).toContain("party:licensee");
    expect(binder).toContain("party:security_manager");
    expect(binder).not.toContain("placements");
    expect(binder[binder.length - 1]).toBe("notes");
    expect(binder).not.toContain("summary");
  });

  it("gives every ticked facility a screen of its own, in the offered order, and the needed officials follow the answers", () => {
    const d: EventDetails = {
      form: 2, products: { binder: true }, facilities: ["stage", "food"], generators: 2,
      elements: [{ id: "ST-1", type: "stage" }, { id: "FD-1", type: "food", gas: "yes" }],
    };
    const ids = wizardSteps(d, 500).map((s) => s.id);
    expect(ids.indexOf("el:stage")).toBe(ids.indexOf("facilities") + 1);
    expect(ids.indexOf("el:food")).toBe(ids.indexOf("el:stage") + 1);
    expect(ids).toEqual(expect.arrayContaining(["party:structural_engineer", "party:generator_operator", "party:gas_technician"]));
    expect(ids).not.toContain("party:security_manager");
    // The licensing items come after what they are suggested from.
    expect(ids.indexOf("licensing")).toBeGreaterThan(ids.indexOf("activities"));
  });

  it("the map and base plan come right after the place (owner, 19.12.2026)", () => {
    const steps = wizardSteps({ form: 2, products: { plan: true, binder: true } }, 3000);
    expect(steps.slice(0, 3).map((s) => s.id)).toEqual(["general", "base", "program"]);
    expect(steps[1]).toEqual({ id: "base", cat: "map", title: "מפה ותוכנית בסיס" });
    // A binder alone has no plan, so no base plan screen.
    expect(wizardSteps({ form: 2, products: { binder: true } }, 3000).map((s) => s.id)).not.toContain("base");
  });

  it("goes on from the nearest screen when the one asked for is gone", () => {
    const before = wizardSteps({ form: 2, products: { plan: true }, facilities: ["led"], elements: [{ id: "LED-1", type: "led" }] }, 1);
    const after = wizardSteps({ form: 2, products: { plan: true } }, 1);
    expect(nearestStep(after, before, "el:led")).toBe("activities");
  });

  it("tells done, partial, empty and unknown apart", () => {
    const d: EventDetails = { form: 2, products: { plan: true }, entrances: 2, exits: "unknown", seats: "yes" };
    expect(stepStatus("gates", d, BASE)).toEqual({ state: "partial", unknown: 1 });
    expect(stepStatus("gates", { ...d, seats: "no" }, BASE)).toEqual({ state: "done", unknown: 1 });
    expect(stepStatus("activities", d, BASE).state).toBe("empty");
    expect(stepStatus("notes", d, BASE).state).toBe("optional");
    const steps = wizardSteps(d, 3000);
    expect(categoryStatus("general", steps, d, BASE).state).toBe("done");
  });
});

describe("wizard screen", () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

  it("saves on next, moves one screen, and the back button returns", async () => {
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true } }));
    open("/projects/p1/form?step=general");
    const name = await screen.findByDisplayValue("פסטיבל");
    fireEvent.change(name, { target: { value: "פסטיבל קיץ" } });
    fireEvent.click(screen.getByRole("button", { name: /הבא/ }));
    await waitFor(() => expect(api.updateDetails).toHaveBeenCalled());
    expect(await screen.findByText("תוכנית בסיס כאן")).toBeTruthy();
    expect(localStorage.getItem("shemer-event-wizard-p1")).toBe("base");
    fireEvent.click(screen.getByRole("button", { name: /הקודם/ }));
    expect(await screen.findByDisplayValue("פסטיבל קיץ")).toBeTruthy();
  });

  it("returns to the screen last seen", async () => {
    localStorage.setItem("shemer-event-wizard-p1", "power");
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true } }));
    open("/projects/p1/form");
    expect(await screen.findByText("חשמל ותאורה")).toBeTruthy();
  });

  it("the last screen ends with 'סיום', back to the project's page", async () => {
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true } }));
    open("/projects/p1/form?step=notes");
    const done = await screen.findByRole("button", { name: /סיום/ });
    expect(screen.queryByRole("button", { name: /הבא/ })).toBeNull();
    fireEvent.click(done);
    expect(await screen.findByText("עמוד הפרויקט")).toBeTruthy();
    expect(api.setStatus).not.toHaveBeenCalled();
  });

  it("a phone that stood on the old summary screen goes on from the last screen", async () => {
    localStorage.setItem("shemer-event-wizard-p1", "summary");
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true } }));
    open("/projects/p1/form");
    expect(await screen.findByText("הערות")).toBeTruthy();
    expect(screen.getByRole("button", { name: /סיום/ })).toBeTruthy();
  });

  it("any screen opens from the list of all screens, each with how complete it is", async () => {
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true }, entrances: 2 }));
    open("/projects/p1/form?step=general");
    await screen.findByDisplayValue("פסטיבל");
    fireEvent.click(screen.getByRole("button", { name: /כל השלבים/ }));
    const list = screen.getByRole("dialog", { name: "כל השלבים" });
    expect(within(list).getByRole("button", { name: /שם ומיקום/ }).getAttribute("aria-current")).toBe("step");
    expect(within(list).getByRole("button", { name: /שם ומיקום/ }).textContent).toMatch(/מלא$/);
    expect(within(list).getByRole("button", { name: /כניסות, יציאות ומושבים/ }).textContent).toMatch(/חלקי$/);
    expect(within(list).getByRole("button", { name: /מלל חופשי/ }).textContent).toMatch(/רשות$/);
    fireEvent.click(within(list).getByRole("button", { name: /גנרטורים ותאורת חירום/ }));
    expect(await screen.findByText("חשמל ותאורה")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "כל השלבים" })).toBeNull();
    await waitFor(() => expect(localStorage.getItem("shemer-event-wizard-p1")).toBe("power"));
  });

  it("the base plan's screen opens the site map", async () => {
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true } }));
    open("/projects/p1/form?step=base");
    expect(await screen.findByText("תוכנית בסיס כאן")).toBeTruthy();
    expect(screen.getByRole("button", { name: /מפת האתר/ }).textContent).toBe("מפת האתר"); // the name says it: no line under it
    fireEvent.click(screen.getByRole("button", { name: /מפת האתר/ }));
    expect(screen.getByText("מפת האתר פתוחה: האחרונה")).toBeTruthy();
  });

  // Owner, 20.12.2026: saved by mistake, and there was no way back to go on marking.
  it("a map that was saved: the button says what is saved, and the photo's own marking opens that map", async () => {
    api.getProject.mockResolvedValue(project({ form: 2, products: { plan: true } }));
    const f = { project_id: "p1", round_no: 1, mime_type: null, size_bytes: 10, sha256: "x", transfer_state: "declared", uploaded_by: "u1", note: null, created_at: "2026-12-20T10:00:00Z" };
    api.listFiles.mockResolvedValueOnce([
      { ...f, id: "a1", role: "aerial", parent_file_id: null, markup_version: null, original_name: "govmap-EV-1.jpg" },
      { ...f, id: "j1", role: "markup_json", parent_file_id: "a1", markup_version: 1, original_name: "govmap-EV-1-סימון-1.json", note: "1 סימונים עם קואורדינטות ITM" },
    ] as never);
    open("/projects/p1/form?step=base");
    await waitFor(() => expect(screen.getByRole("button", { name: /מפת האתר/ }).textContent).toMatch(/סימון אחד שמור/));
    fireEvent.click(screen.getByRole("button", { name: "סימון על התצלום" }));
    expect(screen.getByText("מפת האתר פתוחה: a1")).toBeTruthy();
  });
});

describe("wizard screens, several of one type", () => {
  it("gives each of several stages its own screen and stays with stages when one is added or removed", () => {
    const one: EventDetails = { form: 2, products: { plan: true }, facilities: ["stage"], elements: [{ id: "ST-1", type: "stage" }] };
    const two: EventDetails = { ...one, elements: [{ id: "ST-1", type: "stage" }, { id: "ST-2", type: "stage" }] };
    const a = wizardSteps(one, 1);
    const b = wizardSteps(two, 1);
    expect(b.filter((s) => s.cat === "elements").map((s) => s.id)).toEqual(["facilities", "el:stage#ST-1", "el:stage#ST-2"]);
    expect(nearestStep(b, a, "el:stage")).toBe("el:stage#ST-2");
    expect(nearestStep(a, b, "el:stage#ST-2")).toBe("el:stage");
    expect(stepStatus("el:stage#ST-2", { ...two, elements: [{ id: "ST-1", type: "stage" }, { id: "ST-2", type: "stage", length: 1, width: 2, height: 3 }] }, BASE).state).toBe("done");
  });
});

describe("binder fields (owner, 7.12.2026)", () => {
  it("asks the binder's questions only of a binder, and cash only when something is sold", async () => {
    const { cleanV2, asksCash, neededParties } = await import("@/lib/projects/eventForm");
    const plan = wizardSteps({ form: 2, products: { plan: true } }, 100).map((s) => s.id);
    expect(plan).not.toEqual(expect.arrayContaining(["program"]));
    expect(plan).not.toContain("services");
    expect(plan).not.toContain("site_visit");
    const binder = wizardSteps({ form: 2, products: { binder: true } }, 100).map((s) => s.id);
    expect(binder).toEqual(expect.arrayContaining(["program", "services", "site_visit", "party:medical"]));
    expect(asksCash({ form: 2, products: { binder: true }, bar: "no" })).toBe(false);
    expect(asksCash({ form: 2, products: { binder: true }, bar: "yes" })).toBe(true);
    expect(asksCash({ form: 2, products: { plan: true }, bar: "yes" })).toBe(false);
    expect(neededParties({ form: 2, products: { plan: true } }, 100)).not.toContain("medical");
    // A plan alone keeps none of the binder's answers; a site visit not made keeps no date.
    const c = cleanV2({ form: 2, products: { plan: true }, program: "להקה", toilets: { count: 4 }, site_visit: { visited: "no", date: "2027-01-01" }, bar: "no", bars: 3 });
    expect(c.program).toBeUndefined();
    expect(c.toilets).toBeUndefined();
    expect(c.site_visit).toBeUndefined();
    expect(c.bars).toBeUndefined();
    const b = cleanV2({ form: 2, products: { binder: true }, site_visit: { visited: "no", date: "2027-01-01", notes: "בור" } });
    expect(b.site_visit).toEqual({ visited: "no", notes: "בור" });
  });

  it("a site visit counts as answered only with its date", () => {
    const d: EventDetails = { form: 2, products: { binder: true }, site_visit: { visited: "yes" } };
    expect(stepStatus("site_visit", d, BASE).state).toBe("partial");
    expect(stepStatus("site_visit", { ...d, site_visit: { visited: "yes", date: "2027-05-01" } }, BASE).state).toBe("done");
    expect(stepStatus("program", d, BASE).state).toBe("optional");
  });
});
