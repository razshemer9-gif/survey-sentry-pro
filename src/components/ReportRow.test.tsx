import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SurveyReport } from "@/lib/types";

/**
 * One row of a reports list.
 *
 * A list is handed fresh copies of all its reports several times while it
 * loads, and used to draw every row again each time — hundreds of rows, on a
 * phone. A row is now drawn again only when what it shows has changed. These
 * tests hold both halves: it is left alone when nothing changed, and it is
 * never left showing something stale.
 */

vi.mock("@/lib/offline-db", () => ({ ensureCoverThumb: async () => undefined }));

const { ReportRow } = await import("./ReportRow");
const { showsTheSame } = await import("@/lib/report-summary");

const report = (extra: Partial<SurveyReport> & Record<string, unknown> = {}): SurveyReport => ({
  id: "r-1", surveyType: "general_safety", placeName: "בית ספר אלון", clientName: "עירייה",
  address: "תל חי 1", createdAt: 1_000, updatedAt: 2_000, items: [], ...extra,
} as unknown as SurveyReport);

const row = (r: SurveyReport, props: Record<string, unknown> = {}) => (
  <MemoryRouter><ul><ReportRow report={r} isDark={false} {...props} /></ul></MemoryRouter>
);

afterEach(cleanup);

describe("whether two copies of a report make the same row", () => {
  it("a second copy of the same report does", () => {
    expect(showsTheSame(report(), report())).toBe(true);
  });

  it("the copy from the server's list and the copy on the device do", () => {
    const fromDevice = report({ generalNotes: "kept on the device", items: [] });
    const fromServer = report({ summaryOnly: true, items: [{ id: "i", status: "compliant" }] as unknown as SurveyReport["items"] });
    expect(showsTheSame(fromDevice, fromServer)).toBe(true);
  });

  it("a report edited since does not", () => {
    expect(showsTheSame(report(), report({ updatedAt: 3_000 }))).toBe(false);
  });

  it("a renamed report does not, even with the same stamp", () => {
    expect(showsTheSame(report(), report({ placeName: "בית ספר ברוש" }))).toBe(false);
  });

  it("another kind of survey does not", () => {
    expect(showsTheSame(report(), report({ surveyType: "accessibility" }))).toBe(false);
  });

  it("a picture that has just been made does not", () => {
    expect(showsTheSame(report({ coverPending: true }), report({ coverPhoto: "data:image/jpeg;base64,AAAA" }))).toBe(false);
    expect(showsTheSame(report(), report({ coverPending: true }))).toBe(false);
  });

  it("another report does not", () => {
    expect(showsTheSame(report(), report({ id: "r-2" }))).toBe(false);
  });
});

describe("a row on screen", () => {
  it("shows the new name when the report is renamed", () => {
    const view = render(row(report()));
    expect(screen.getByText("בית ספר אלון")).toBeInTheDocument();
    view.rerender(row(report({ placeName: "בית ספר ברוש", updatedAt: 3_000 })));
    expect(screen.getByText("בית ספר ברוש")).toBeInTheDocument();
    expect(screen.queryByText("בית ספר אלון")).not.toBeInTheDocument();
  });

  it("shows and drops 'waiting to be sent' as that changes", () => {
    const r = report();
    const view = render(row(r, { pendingSync: true }));
    expect(screen.getByText("ממתין לסנכרון")).toBeInTheDocument();
    view.rerender(row(r, { pendingSync: false }));
    expect(screen.queryByText("ממתין לסנכרון")).not.toBeInTheDocument();
  });

  it("turns into something to pick when the list goes into select mode", () => {
    const r = report();
    const view = render(row(r, { onToggleSelect: () => {} }));
    expect(screen.getByRole("link", { name: /בית ספר אלון/ })).toBeInTheDocument();
    view.rerender(row(r, { onToggleSelect: () => {}, selecting: true }));
    expect(screen.queryByRole("link", { name: /בית ספר אלון/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { pressed: false })).toBeInTheDocument();
    view.rerender(row(r, { onToggleSelect: () => {}, selecting: true, selected: true }));
    expect(screen.getByRole("button", { pressed: true })).toBeInTheDocument();
  });

  it("shows the picture once there is one", () => {
    const view = render(row(report({ coverPending: true })));
    expect(document.querySelector("img")).toBeNull();
    view.rerender(row(report({ coverPhoto: "data:image/jpeg;base64,AAAA" })));
    expect(document.querySelector("img")?.getAttribute("src")).toBe("data:image/jpeg;base64,AAAA");
  });
});
