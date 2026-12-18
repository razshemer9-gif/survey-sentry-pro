/**
 * Event form v2 (owner, 7.12.2026): fields show only when they apply, several elements of a type, saving by itself,
 * the summary marks "לא ידוע" and folds the empty fields away, and ID numbers only to whom may see them.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import type { EventDetails, Project } from "@/lib/projects/api";

const api = vi.hoisted(() => ({
  finalMissing: vi.fn(async () => [] as string[]),
  listParties: vi.fn(async () => []),
  listPartyIds: vi.fn(async () => []),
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

import { EventForm } from "./EventForm";
import { EventEditor, EventSummary } from "./EventProject";
import type { FormValue } from "./DetailsForm";

function project(details: EventDetails, extra: Partial<Project> = {}): Project {
  return {
    id: "p1", code: "EV-1", type_code: "mass_event", title: "פסטיבל", site_address: "הרצל 1, אזור", event_date: "2027-06-01",
    expected_attendance: 3000, notes: null, details, status: "submitted", status_before_hold: null, current_round: 0, row_version: 5,
    created_by: "u1", created_at: "2026-12-07T10:00:00Z", updated_at: "2026-12-07T10:00:00Z", ...extra,
  } as Project;
}

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{ui}</QueryClientProvider></MemoryRouter>);
}

function FormHarness({ initial }: { initial: EventDetails }) {
  const [v, setV] = useState<FormValue>({
    base: { title: "x", site_address: null, event_date: null, expected_attendance: null, notes: null }, event: initial,
  });
  return (
    <>
      <EventForm value={v} onChange={setV} isOwner={false} />
      <pre data-testid="out">{JSON.stringify(v.event)}</pre>
    </>
  );
}
const out = () => JSON.parse(screen.getByTestId("out").textContent ?? "{}") as EventDetails;

describe("event form v2", () => {
  beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

  it("shows the binder's fields only when the binder is ordered, and nothing is pre-chosen", () => {
    wrap(<FormHarness initial={{ form: 2, products: { plan: true } }} />);
    expect(screen.queryByText("פתיחת שערים")).toBeNull();
    expect(screen.queryByText("אופי הקהל")).toBeNull();
    expect(screen.getByText("מיקומים בתוכנית")).toBeTruthy();
    // The date mode only picks which date box shows; every answer starts empty.
    const answers = screen.getAllByRole("radio").filter((r) => r.closest("[aria-label]")?.getAttribute("aria-label") !== "מועד");
    expect(answers.every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    fireEvent.click(screen.getByText("אוגדן בטיחות"));
    expect(screen.getByText("פתיחת שערים")).toBeTruthy();
    expect(screen.getByText("אופי הקהל")).toBeTruthy();
    expect(out().products).toEqual({ plan: true, binder: true });
  });

  it("asks how many seats only after 'yes', and adds a second stage with its own id", () => {
    wrap(<FormHarness initial={{ form: 2, products: { plan: true } }} />);
    expect(screen.queryByText("כמה מושבים")).toBeNull();
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "מושבים" })).getByText("כן"));
    expect(screen.getByText("כמה מושבים")).toBeTruthy();
    fireEvent.click(screen.getByText("במה"));
    fireEvent.click(screen.getByText("הוסף עוד במה"));
    expect(out().elements?.map((e) => e.id)).toEqual(["ST-1", "ST-2"]);
  });

  it("keeps 'לא ידוע' apart from 'no' and from an empty answer", () => {
    wrap(<FormHarness initial={{ form: 2, products: { plan: true } }} />);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "בר" })).getByText("לא ידוע"));
    expect(out().bar).toBe("unknown");
    expect(out().seats).toBeUndefined();
  });

  it("under the exits box: the one mandatory number, and a red line when fewer are planned", () => {
    const p = project({ form: 2, products: { plan: true }, exits: 3 });
    wrap(<EventEditor p={p} isOwner={false} sections={["crowd"]} onDone={() => undefined} onSaved={() => undefined} />);
    expect(screen.getByText("חסרות יציאות: מתוכננות 3, חובה לפחות 4")).toBeTruthy();
    expect(screen.queryByText(/נוסחה/)).toBeNull();
  });

  it("under the exits box, with enough exits: only the rule for this crowd", () => {
    const p = project({ form: 2, products: { plan: true }, exits: 4 });
    wrap(<EventEditor p={p} isOwner={false} sections={["crowd"]} onDone={() => undefined} onSaved={() => undefined} />);
    expect(screen.getByText(/חובה לפחות 4 יציאות ל-3,000 איש/)).toBeTruthy();
    expect(screen.queryByText(/חסרות יציאות/)).toBeNull();
  });

  it("saves by itself a moment after a change, as form 2, without touching the project's columns", async () => {
    const p = project({ form: 2, products: { plan: true } });
    wrap(<EventEditor p={p} isOwner={false} sections={["activities"]} onDone={() => undefined} onSaved={() => undefined} />);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "בר" })).getByText("כן"));
    await waitFor(() => expect(api.setDetails).toHaveBeenCalledTimes(1), { timeout: 3000 });
    const sent = api.setDetails.mock.calls[0][1] as EventDetails;
    expect(sent).toMatchObject({ form: 2, products: { plan: true }, bar: "yes" });
    expect(api.updateDetails).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText("נשמר")).toBeTruthy());
  });

  it("summary: marks unknown, folds the empty fields away (grey, never red), and shows one mandatory exits number", async () => {
    const p = project({ form: 2, products: { plan: true, binder: true }, bar: "unknown", exits: 3 });
    wrap(<EventSummary p={p} missing={["יום / לילה"]} canEdit isOwner canSeeIds onChanged={() => undefined} />);
    expect(screen.getByText("תוכנית בטיחות + אוגדן בטיחות")).toBeTruthy();
    expect(screen.getAllByText("לא ידוע").length).toBeGreaterThan(0);
    // 3,000 people: at least 4 exits, one rule. 3 planned → a red line; no formula and no choice.
    const crowd = within(screen.getByText("קהל, כניסות ויציאות").closest("section")!);
    expect(crowd.getByText("לפחות 4")).toBeTruthy();
    expect(crowd.getByText("חסרות יציאות: מתוכננות 3, חובה לפחות 4")).toBeTruthy();
    expect(screen.queryByText(/נוסחה/)).toBeNull();
    // What was entered shows; a field nobody filled waits behind one quiet line per group.
    const event = within(screen.getByText("פרטי האירוע").closest("section")!);
    expect(event.getByText("הרצל 1, אזור")).toBeTruthy();
    expect(event.queryByText("לא הוזן")).toBeNull();
    fireEvent.click(event.getByRole("button", { name: /שדות ריקים|שדה ריק אחד/ }));
    const empty = event.getAllByText("לא הוזן");
    expect(empty.length).toBeGreaterThan(0);
    expect(empty.every((e) => !e.className.includes("red"))).toBe(true);
    // The start of work and what blocks it live in the page's "next step" card, not in the summary.
    expect(screen.queryByRole("button", { name: /אישור התחלת עבודה/ })).toBeNull();
    expect(screen.queryByText("חסר לפני שאפשר להתחיל לעבוד:")).toBeNull();
  });

  it("a worker sees the same mandatory exits number, and no formula", () => {
    const p = project({ form: 2, products: { plan: true }, exits: 4 });
    wrap(<EventSummary p={p} missing={[]} canEdit={false} isOwner={false} canSeeIds={false} onChanged={() => undefined} />);
    expect(screen.getByText("לפחות 4")).toBeTruthy();
    expect(screen.queryByText(/חסרות יציאות/)).toBeNull();
    expect(screen.queryByText(/נוסחה/)).toBeNull();
  });

  it("the ID number box shows only to the owner and the project's opener", async () => {
    const p = project({ form: 2, products: { binder: true } });
    const { unmount } = wrap(<EventSummary p={p} missing={[]} canEdit isOwner={false} canSeeIds={false} onChanged={() => undefined} />);
    fireEvent.click(within(screen.getByText("בעלי תפקידים").closest("section")!).getByText("עריכה"));
    expect(screen.queryByText('ת"ז / ח"פ')).toBeNull();
    unmount();
    wrap(<EventSummary p={p} missing={[]} canEdit isOwner={false} canSeeIds onChanged={() => undefined} />);
    fireEvent.click(within(screen.getByText("בעלי תפקידים").closest("section")!).getByText("עריכה"));
    expect(screen.getAllByText('ת"ז / ח"פ').length).toBe(2);
  });
});
