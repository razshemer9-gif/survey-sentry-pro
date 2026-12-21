import { forwardRef, Ref, startTransition, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { PrintableReport } from "@/components/PrintableReport";
import type { ConsultantSettings, SurveyReport } from "@/lib/types";

/**
 * The report as it will be printed, kept off screen for the PDF to be made
 * from.
 *
 * It is the whole report — every page, every finding, every photograph — and
 * it used to be drawn again on every letter typed anywhere in the editor,
 * because it sat inside the editor and was handed the report as it changed.
 * On a phone that was most of the work of each keystroke, and it is why
 * typing into a long report lagged behind the fingers.
 *
 * Nobody looks at this copy while they type. So it now follows the report
 * at a distance: it is redrawn once the writing has paused, and brought up
 * to date on the spot — `flush` — the moment a PDF is asked for. What comes
 * out is the same; the typing no longer pays for it.
 *
 * And the redraw itself gives way: it is done as a transition, so a letter or
 * a tap that arrives halfway through is answered first and the redraw picks
 * up afterwards, instead of the editor standing still until it is finished.
 */
export interface PrintMountHandle {
  /** Draw the report as it is right now. Call before making a PDF from it. */
  flush: () => void;
}

/** How long the writing must pause before the printed copy is redrawn. */
export const PRINT_LAG_MS = 700;

interface Props {
  report: SurveyReport;
  settings: ConsultantSettings;
  /** The cover photograph cut to the cover's shape, once that is ready. */
  coverPhoto: string | null;
  /** The printed report's own element — what the PDF is made from. */
  printRef: Ref<HTMLDivElement>;
}

type Shown = Pick<Props, "report" | "settings" | "coverPhoto">;

export const PrintMount = forwardRef<PrintMountHandle, Props>(function PrintMount(
  { report, settings, coverPhoto, printRef },
  ref,
) {
  const latest = useRef<Shown>({ report, settings, coverPhoto });
  latest.current = { report, settings, coverPhoto };
  // Nothing at first: the editor is on screen and answering before the
  // printed copy is drawn for the first time.
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => startTransition(() => setShown(latest.current)), PRINT_LAG_MS);
    return () => clearTimeout(timer);
  }, [report, settings, coverPhoto]);

  useImperativeHandle(ref, () => ({
    flush: () => flushSync(() => setShown(latest.current)),
  }), []);

  // The same element for as long as `shown` is the same, so the letters in
  // between cost this component nothing: React sees nothing to redraw.
  const body = useMemo(() => {
    if (!shown) return null;
    const printed = shown.coverPhoto ? { ...shown.report, coverPhoto: shown.coverPhoto } : shown.report;
    return <PrintableReport ref={printRef} report={printed} settings={shown.settings} />;
  }, [shown, printRef]);

  // id="pdf-print-mount" is what lib/pdf-generate looks for, and it relies on
  // this element being fixed at a known place just below the screen.
  return createPortal(
    <div
      id="pdf-print-mount"
      aria-hidden="true"
      style={{ position: "fixed", top: "100vh", left: 0, pointerEvents: "none" }}
    >
      {body}
    </div>,
    document.body,
  );
});
