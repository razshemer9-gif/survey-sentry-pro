import { createRef, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsultantSettings, SurveyReport } from "@/lib/types";

/**
 * The printed copy of the report, kept off screen for the PDF.
 *
 * It is the whole report, and it used to be drawn again on every letter
 * typed. These tests hold the new arrangement: typing does not redraw it,
 * a pause does, and a PDF is never made from a copy that is behind.
 */

const draws = vi.fn();
vi.mock("@/components/PrintableReport", async () => {
  const { forwardRef } = await import("react");
  return {
    PrintableReport: forwardRef<HTMLDivElement, { report: SurveyReport }>(({ report }, ref) => {
      draws(report.placeName);
      return <div ref={ref} data-testid="printed">{report.placeName}|{report.coverPhoto ?? "no cover"}</div>;
    }),
  };
});

const { PrintMount, PRINT_LAG_MS } = await import("./PrintMount");
type Handle = import("./PrintMount").PrintMountHandle;

const SETTINGS = {} as ConsultantSettings;
const base = { id: "r", items: [], placeName: "" } as unknown as SurveyReport;

/** The editor, as far as this matters: a field, and the printed copy of what is in it. */
function Editor({ handle, cover = null }: { handle: React.RefObject<Handle>; cover?: string | null }) {
  const [report, setReport] = useState(base);
  const printRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <input aria-label="name" value={report.placeName} onChange={(e) => setReport({ ...report, placeName: e.target.value })} />
      <PrintMount ref={handle} printRef={printRef} report={report} settings={SETTINGS} coverPhoto={cover} />
    </>
  );
}

const type = (text: string) => fireEvent.change(screen.getByLabelText("name"), { target: { value: text } });
const printed = () => screen.queryByTestId("printed")?.textContent;

beforeEach(() => { vi.useFakeTimers(); draws.mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the printed copy while the report is being written", () => {
  it("is not drawn again for each letter", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} />);
    act(() => { vi.advanceTimersByTime(PRINT_LAG_MS + 10); });
    draws.mockClear();

    for (const text of ["ב", "בי", "בית", "בית ", "בית ס", "בית ספ", "בית ספר"]) {
      type(text);
      act(() => { vi.advanceTimersByTime(100); });
    }
    expect(draws).not.toHaveBeenCalled();
  });

  it("catches up once the writing pauses", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} />);
    type("בית ספר");
    act(() => { vi.advanceTimersByTime(PRINT_LAG_MS + 10); });
    expect(printed()).toBe("בית ספר|no cover");
    expect(draws).toHaveBeenCalledTimes(1);
  });

  it("does not hold up the editor's first appearance", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} />);
    expect(draws).not.toHaveBeenCalled();
    expect(document.getElementById("pdf-print-mount")).not.toBeNull();
  });
});

describe("making a PDF", () => {
  it("is from the report as it is at that moment, not as it was at the last pause", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} />);
    act(() => { vi.advanceTimersByTime(PRINT_LAG_MS + 10); });
    type("תל חי 70");
    // The button is pressed straight away, before any pause.
    act(() => { handle.current!.flush(); });
    expect(printed()).toBe("תל חי 70|no cover");
  });

  it("works on a report that was opened a moment ago", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} />);
    act(() => { handle.current!.flush(); });
    expect(printed()).toBe("|no cover");
  });

  it("prints the cover photograph cut to shape, where there is one", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} cover="cropped-cover" />);
    act(() => { handle.current!.flush(); });
    expect(printed()).toBe("|cropped-cover");
  });

  it("stays where the PDF maker looks for it", () => {
    const handle = createRef<Handle>();
    render(<Editor handle={handle} />);
    act(() => { handle.current!.flush(); });
    const mount = document.getElementById("pdf-print-mount")!;
    expect(mount.parentElement).toBe(document.body);
    expect(mount.style.position).toBe("fixed");
    expect(mount.style.top).toBe("100vh");
    expect(mount.contains(screen.getByTestId("printed"))).toBe(true);
  });
});
