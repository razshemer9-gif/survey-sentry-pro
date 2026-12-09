// Heavy PDF generation — jsPDF + html2canvas live ONLY here.
// This module is loaded on demand (dynamic import) when the user actually
// generates a PDF, keeping the libraries out of the initial bundle.
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { isMobileDevice } from "./pdf";
import { computeSlices } from "./pdf-slices";
import { containRect, embeddable, withinSlice } from "./pdf-crisp";

/**
 * How long one step of drawing may take before the report is given up on.
 *
 * Nothing here used to have a limit: one photograph that never finished
 * loading — on a phone, under memory pressure, or a stored link that never
 * answers — left the button on "מפיק 2 מתוך 5…" for good, and the reports
 * after it were never made. A step that overruns now fails this report with
 * an error instead, so the editor says so and a list of reports goes on to
 * the next one. The limits are far above what a working step takes, even
 * for a long report on an old phone.
 */
const IMAGES_TIMEOUT_MS = 20_000;
const CAPTURE_TIMEOUT_MS = 60_000;

function withDeadline<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // html2canvas draws from a copy of the page in a hidden iframe and
      // removes it only when it finishes; one that never finishes would
      // otherwise stay behind, holding every image in it.
      document.querySelectorAll("iframe.html2canvas-container").forEach((f) => f.remove());
      reject(new Error(`[PDF] ${what} timed out after ${ms / 1000}s`));
    }, ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * The finished report: the file to share, and every page as it was drawn.
 *
 * The pages come back because the consultant reads the report before sending
 * it, and that reading has to happen inside the app. Handing the PDF to the
 * phone instead opens Safari's own viewer, and a share made from there is a
 * share of the PAGE — which is how "blob:https://…" kept arriving in WhatsApp
 * beside the file. These are the very images the PDF is built from, so what
 * is reviewed is exactly what is sent.
 */
export interface PdfResult {
  file: File;
  /** One JPEG data URL per page, in order. */
  pages: string[];
}

export interface PdfOptions {
  /**
   * Whether to hand the file to the browser, which downloads or opens it.
   * Right for a desktop, where there is no file sharing and a download is
   * what is wanted; wrong for a phone, where the app previews and shares it.
   */
  download?: boolean;
}

export async function generateReportPdf(
  element: HTMLElement | null,
  fileName: string,
  options: PdfOptions = {},
): Promise<PdfResult> {
  if (!element) {
    console.error("[PDF] printRef is null — portal not mounted yet");
    throw new Error("PDF element not found");
  }
  if (!element.innerHTML.trim()) {
    console.error("[PDF] printRef.innerHTML is empty");
    throw new Error("PDF element is empty");
  }

  const container = element.parentElement;
  if (!container) throw new Error("PDF element has no parent container");

  const elWidth  = element.scrollWidth;
  const elHeight = element.scrollHeight;

  if (elHeight === 0) {
    console.error("[PDF] element.scrollHeight === 0");
    throw new Error("PDF element has no height");
  }

  console.log(`[PDF] element ${elWidth}×${elHeight}px`);

  // ── Wait for fonts ───────────────────────────────────────────────────────
  if ((document as any).fonts?.ready) await (document as any).fonts.ready;

  // ── Wait for images ──────────────────────────────────────────────────────
  const imgs = Array.from(element.querySelectorAll<HTMLImageElement>("img"));
  await withDeadline(
    Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              img.addEventListener("load", () => res(), { once: true });
              img.addEventListener("error", () => res(), { once: true });
            }),
      ),
    ),
    IMAGES_TIMEOUT_MS,
    `${imgs.filter((img) => !img.complete).length} image(s) still loading`,
  );

  const PX_TO_MM = 25.4 / 96;

  // ── Closing footer (opt-in) ──────────────────────────────────────────────
  // A report may mark one element with [data-pdf-page-footer]. When present we
  // capture it once, remove it from the sliced content flow, and stamp it at
  // the foot of the LAST page — it closes the report rather than running along
  // the bottom of every page, which is how it read when a long report spilled
  // onto another page. Reports without such an element are unaffected.
  // This is a single small strip of text (a header row or two), captured
  // once regardless of how many pages the report has — nowhere near iOS
  // Safari's canvas-size limits even at a high scale — so unlike the main
  // content slices, there's no reason to cap it lower on mobile.
  const scaleForFooter = 2;
  const footerEl = element.querySelector<HTMLElement>("[data-pdf-page-footer]");
  let footerData: string | null = null;
  let footerHpx = 0;
  const GAP_PX = 6;
  if (footerEl) {
    footerHpx = Math.ceil(footerEl.getBoundingClientRect().height);
    const fCanvas = await withDeadline(html2canvas(footerEl, {
      scale: scaleForFooter,
      backgroundColor: "#ffffff",
      useCORS: true,
      windowWidth: element.scrollWidth,
      width: element.scrollWidth,
      height: footerHpx,
    }), CAPTURE_TIMEOUT_MS, "footer capture");
    footerData = fCanvas.toDataURL("image/jpeg", 0.95);
    // Remove from content flow so it isn't rendered inline in the slices.
    footerEl.style.display = "none";
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }
  const footerHmm = footerHpx * PX_TO_MM;
  const gapMm = footerEl ? GAP_PX * PX_TO_MM : 0;

  // ── Numeric page numbers (opt-in) ────────────────────────────────────────
  // A report may mark its root with [data-pdf-page-numbers]. jsPDF's built-in
  // fonts don't support Hebrew glyphs (all Hebrew text in this app is
  // rasterized via html2canvas, never drawn as native jsPDF text), so this
  // stamps digits only — "1 / 3" — never Hebrew words. Reports without the
  // marker are unaffected.
  const showPageNumbers = element.hasAttribute("data-pdf-page-numbers");

  // ── Page sizing and smart break calculation ──────────────────────────────
  // iOS Safari limits canvas height to ~4096px and total area to ~16 MP, and
  // over the limit it allocates the canvas but draws nothing — a report comes
  // out blank, or generating it kills the tab, rather than failing cleanly.
  //
  // These numbers are therefore left exactly where years of field use put
  // them. Capturing a phone at scale 2 instead of 1.5 was tried for sharper
  // text and reverted: it takes the capture from 3.5 MP to 9.3 MP, and "הפק
  // PDF" stopped working on the consultant's own phone. Sharpening this has
  // to come from shorter slices at a higher scale, not from a bigger canvas.
  const isMobile = isMobileDevice();
  const scale    = isMobile ? 1.5 : 2;
  const MAX_PX   = isMobile ? 3_500_000 : 14_000_000;
  const MAX_H    = isMobile ? 3_500     : 7_000;
  // Reserve room for the footer so content + footer stays within the canvas cap.
  const PAGE_H   = Math.max(200, Math.min(MAX_H, Math.floor(MAX_PX / (elWidth * scale))) - footerHpx - GAP_PX);

  // Content height without the (now hidden) footer.
  const contentHeight = footerEl ? element.scrollHeight : elHeight;

  // Positions of [data-pdf-no-break] cards relative to the element's top.
  // Must be computed before any marginTop manipulation.
  const elTop    = element.getBoundingClientRect().top;
  const noBreaks = Array.from(
    element.querySelectorAll<HTMLElement>("[data-pdf-no-break]"),
  ).map((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top - elTop, bottom: r.bottom - elTop };
  });

  // Positions of [data-pdf-page-break] elements — force a new page to start here.
  const pageBreaks = Array.from(
    element.querySelectorAll<HTMLElement>("[data-pdf-page-break]"),
  ).map((el) => el.getBoundingClientRect().top - elTop);

  const slices = computeSlices({ contentHeight, pageH: PAGE_H, noBreaks, pageBreaks });

  // Stamps and signatures, laid into the PDF from their own pixels rather
  // than through the page's picture (see ./pdf-crisp). Measured here, before
  // the page is slid about, against the same top as the breaks above.
  const elLeft = element.getBoundingClientRect().left;
  const crisp = Array.from(element.querySelectorAll<HTMLImageElement>("img[data-pdf-crisp]"))
    .filter((img) => !img.closest("[data-pdf-page-footer]"))
    .flatMap((img, n) => {
      const src = embeddable(img);
      if (!src) return [];
      const r = img.getBoundingClientRect();
      const cs = getComputedStyle(img);
      const px = (v: string) => parseFloat(v) || 0;
      const left = px(cs.borderLeftWidth) + px(cs.paddingLeft);
      const top = px(cs.borderTopWidth) + px(cs.paddingTop);
      const right = px(cs.borderRightWidth) + px(cs.paddingRight);
      const bottom = px(cs.borderBottomWidth) + px(cs.paddingBottom);
      const box = containRect(
        { x: r.left - elLeft + left, y: r.top - elTop + top, w: r.width - left - right, h: r.height - top - bottom },
        img.naturalWidth, img.naturalHeight,
      );
      const id = String(n);
      img.setAttribute("data-pdf-crisp-id", id);
      return [{ img, id, box, ...src }];
    });

  console.log(`[PDF] scale=${scale}, PAGE_H=${PAGE_H}px, slices=${slices.length}, total=${contentHeight}px, footer=${footerHpx}px`);

  const pageWmm  = elWidth * PX_TO_MM;

  // ── Capture each slice via the "marginTop slide" technique ───────────────
  // The container (#pdf-print-mount) is position:fixed; top:100vh — always
  // at a known viewport position.  For each slice we:
  //   1. Shrink the container to sliceH + overflow:hidden
  //   2. Slide the element up by sliceTop using a negative margin-top
  //   3. html2canvas(container) captures the container from its own top —
  //      no document-coordinate math needed for the fixed element.
  const savedOverflow  = container.style.overflow;
  const savedHeight    = container.style.height;
  const savedMarginTop = element.style.marginTop;

  let pdf!: jsPDF;
  const pages: string[] = [];

  try {
    for (let i = 0; i < slices.length; i++) {
      const { top: pageTop, height: pageH } = slices[i];
      const contentHmm = pageH * PX_TO_MM;
      // Only the closing page carries the footer, so only it is taller by the
      // footer + gap. Pages are sized to their own slice, so the others simply
      // end where their content does — no band is held open for a footer that
      // is not drawn on them.
      const drawFooterHere = !!footerData && i === slices.length - 1;
      const pageHmm = contentHmm + (drawFooterHere ? gapMm + footerHmm : 0);

      container.style.overflow = "hidden";
      container.style.height   = pageH + "px";
      element.style.marginTop  = `-${pageTop}px`;

      // Two rAF ticks so the browser repaints before capturing
      await new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      );

      // The stamps wholly on this page are left out of its picture — only
      // in html2canvas's copy of it, never on screen — and laid in below.
      const crispHere = crisp.filter((c) => withinSlice(c.box, pageTop, pageH));
      const hide = new Set(crispHere.map((c) => c.id));

      const canvas = await withDeadline(html2canvas(container, {
        scale,
        backgroundColor: "#ffffff",
        useCORS:         true,
        windowWidth:     elWidth,
        width:           elWidth,
        height:          pageH,
        onclone: (doc) => {
          doc.querySelectorAll<HTMLElement>("img[data-pdf-crisp-id]").forEach((el) => {
            if (hide.has(el.getAttribute("data-pdf-crisp-id") ?? "")) el.style.visibility = "hidden";
          });
        },
      }), CAPTURE_TIMEOUT_MS, `page ${i + 1} capture`);

      const imgData = canvas.toDataURL("image/jpeg", 0.95);
      // The in-app preview is these same pictures, so it gets the stamps
      // drawn back in — at the page's resolution, which is all it shows.
      if (crispHere.length) {
        const ctx = canvas.getContext("2d")!;
        // html2canvas leaves its own scale set on the context; draw in the
        // canvas's pixels.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingQuality = "high";
        for (const c of crispHere) {
          ctx.drawImage(c.img, c.box.x * scale, (c.box.y - pageTop) * scale, c.box.w * scale, c.box.h * scale);
        }
        pages.push(canvas.toDataURL("image/jpeg", 0.95));
      } else {
        pages.push(imgData);
      }

      // jsPDF's [w, h] format array must match the orientation label it's
      // given, or jsPDF "corrects" it by swapping w/h — e.g. asking for
      // "portrait" with a slice shorter than it is wide (any section that
      // doesn't fill a full page) silently swaps to [h, w], while the image
      // is still placed using the original pageWmm/contentHmm, so the right
      // side of the content lands outside the now-narrower page and gets
      // clipped. Every one of our slices is conceptually a portrait page —
      // just label it "landscape" whenever it happens to be wider than tall
      // so jsPDF's swap-correction never fires and the MediaBox always
      // matches exactly what was drawn.
      const pageOrientation = pageHmm < pageWmm ? "landscape" : "portrait";
      if (i === 0) {
        pdf = new jsPDF({
          orientation: pageOrientation,
          unit:        "mm",
          format:      [pageWmm, pageHmm],
        });
      } else {
        (pdf as any).addPage([pageWmm, pageHmm], pageOrientation);
      }

      pdf.addImage(imgData, "JPEG", 0, 0, pageWmm, contentHmm, undefined, "FAST");

      for (const c of crispHere) {
        pdf.addImage(
          c.data, c.format,
          c.box.x * PX_TO_MM, (c.box.y - pageTop) * PX_TO_MM, c.box.w * PX_TO_MM, c.box.h * PX_TO_MM,
          `crisp-${c.id}`, "FAST",
        );
      }

      // Stamp the closing footer, on the last page only.
      if (drawFooterHere) {
        pdf.addImage(footerData!, "JPEG", 0, contentHmm + gapMm, pageWmm, footerHmm, undefined, "FAST");
      }

      // Digits-only page indicator (see comment above showPageNumbers).
      if (showPageNumbers && slices.length > 1) {
        pdf.setFontSize(9);
        pdf.setTextColor(140, 140, 140);
        pdf.text(`${i + 1} / ${slices.length}`, pageWmm / 2, pageHmm - 4, { align: "center" });
      }
    }
  } finally {
    // Always restore — even if html2canvas throws
    container.style.overflow = savedOverflow;
    container.style.height   = savedHeight;
    element.style.marginTop  = savedMarginTop;
    if (footerEl) footerEl.style.display = "";
    for (const c of crisp) c.img.removeAttribute("data-pdf-crisp-id");
  }

  // ── Deliver ──────────────────────────────────────────────────────────────
  const blob = pdf.output("blob");

  // Sharing is never started from here, and on a phone neither is opening.
  // Handing the file to the browser there switches to Safari's own viewer,
  // and the share the consultant then reaches for is the viewer's: it shares
  // the PAGE, which is how the "blob:https://…" line kept arriving in
  // WhatsApp beside the report. The caller previews the pages in the app and
  // shares this exact file from its own button instead.
  const file = new File([blob], fileName, { type: "application/pdf" });
  if (options.download) {
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement("a");
      a.href          = url;
      a.download      = fileName;
      a.rel           = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  }
  return { file, pages };
}
