// Pinch-to-zoom on the report editor, and only there.
//
// The app as a whole does not zoom: index.html says so, and the screens
// were laid out for a phone held at arm's length. The report editor is
// different. Its requirement texts, hints and photos are small print, and
// some of the people filling it in cannot read them at that size — so while
// the editor is on screen, the page may be pinched larger.
//
// It is done by rewriting the viewport tag on the way in and putting back
// what was there on the way out, so leaving the editor also leaves the zoom
// behind: a browser told it may no longer zoom returns to its normal size.
// The page is marked with .pinch-zoom meanwhile, which src/index.css uses to
// keep an iPhone from zooming in on its own at every tap on a text box.

export const VIEWPORT_ZOOMABLE = "width=device-width, initial-scale=1.0";
export const PINCH_ZOOM_CLASS = "pinch-zoom";

/**
 * Lets the page be pinched larger until the returned function is called,
 * which restores the viewport exactly as it was.
 */
export function allowPinchZoom(doc: Document = document): () => void {
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const root = doc.documentElement;
  const before = meta?.getAttribute("content") ?? null;
  meta?.setAttribute("content", VIEWPORT_ZOOMABLE);
  root.classList.add(PINCH_ZOOM_CLASS);
  return () => {
    if (meta && before !== null) meta.setAttribute("content", before);
    root.classList.remove(PINCH_ZOOM_CLASS);
  };
}
