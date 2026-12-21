// Heavy PDF generation — jsPDF + html2canvas live ONLY here.
// This module is loaded on demand (dynamic import) when the user actually
// generates a PDF, keeping the libraries out of the initial bundle.
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { isMobileDevice } from "./pdf";
import { A4_H_MM, A4_W_MM, a4ContentHeightPx, computeSlices, keepWithNext, openFrames, type FrameBox, type NoBreakCard } from "./pdf-slices";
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
 * What html2canvas copies of the page, for a picture of `root`.
 *
 * html2canvas does not copy the element it is asked for: it copies the whole
 * document into a hidden frame, asking the browser for the style of every
 * element on the way, and waits there for every picture in it. The report is
 * drawn into its own mount at the foot of <body>, beside the whole editor it
 * was made from — every finding card, every photograph — and a report is
 * drawn a page at a time, so all of that was copied again for every page.
 * That was most of the wait for "הפק PDF".
 *
 * So only the mount and what leads to it are copied, with the styles of the
 * page (they sit in <head>, or are <style>/<link> elements anywhere). The
 * mount is position:fixed, so nothing beside it decides where anything in it
 * falls, and the picture is the same one.
 */
export function onlyUnder(root: HTMLElement) {
  return (node: Element): boolean => {
    if (node.contains(root) || root.contains(node)) return false;
    if (node.tagName === "STYLE" || node.tagName === "LINK") return false;
    if (node.ownerDocument?.head?.contains(node)) return false;
    return true;
  };
}

/**
 * The boxes a page break must not cut through, although the layout never
 * marked them with [data-pdf-no-break].
 *
 * While a page was as tall as the device could rasterize, a report had one
 * break or none, and marking the cards by hand was enough. On sheets of A4 a
 * report breaks every 1122px, and the break finds whatever was left unmarked:
 * a row of a table, the column headers above it, a line of a paragraph. So
 * nothing that holds a line of text or a picture is left to chance:
 *
 *  - it is kept whole together with the row it sits in — its <tr>, or the
 *    small flex/grid boxes around it, which is how the tables here are built
 *    (a row is a grid, its cells the grid's children) — so a row that does
 *    not fit goes to the next sheet whole;
 *  - a paragraph too long to be treated as one box may still run over the
 *    break, but only between two of its lines, never through one.
 */
/** What the layout marks as a box no break may cut ("soft" ones aside). */
const STRICT_NO_BREAK = '[data-pdf-no-break]:not([data-pdf-no-break="soft"])';

function unmarkedBoxes(root: HTMLElement, pageH: number, rel: (r: DOMRect) => NoBreakCard): NoBreakCard[] {
  const small = pageH / 2;
  const out: NoBreakCard[] = [];
  const done = new Set<Element>();
  const isRowBox = (el: HTMLElement) => /^(inline-)?(flex|grid)$/.test(getComputedStyle(el).display);
  const take = (el: Element): boolean => {
    if (done.has(el)) return true;
    const r = el.getBoundingClientRect();
    if (r.height <= 0.5 || r.height > pageH) return false;
    done.add(el);
    out.push(rel(r));
    return true;
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node as HTMLElement;
    const isImg = el.tagName === "IMG";
    const texts = isImg ? [] : Array.from(el.childNodes).filter((c) => c.nodeType === Node.TEXT_NODE && c.textContent?.trim());
    if (!isImg && texts.length === 0) continue;
    if (el.closest(STRICT_NO_BREAK)) continue; // the layout already keeps it whole
    const h = el.getBoundingClientRect().height;
    if (h <= 0.5) continue; // not drawn: the running header and footer, taken out of the flow

    let row: HTMLElement = el;
    const tr = el.closest("tr");
    if (tr && root.contains(tr)) {
      row = tr as HTMLElement;
    } else {
      for (let p = el.parentElement; p && p !== root && isRowBox(p) && p.getBoundingClientRect().height <= small; p = p.parentElement) row = p;
    }
    if (row !== el && take(row)) continue;
    if ((isImg || h <= small) && take(el)) continue;

    const range = document.createRange();
    for (const t of texts) {
      range.selectNodeContents(t);
      for (const r of Array.from(range.getClientRects())) if (r.height > 0.5) out.push(rel(r));
    }
  }
  return out;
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
  /** The report's number, printed in its head and at the foot of every page. Without one the pages are as they always were. */
  reportNo?: string | null;
}

/**
 * html2canvas finds where a font's baseline sits by measuring a 1×1 image it
 * puts beside a word, in a hidden box of its own at the end of the page. The
 * app's base stylesheet makes every image a block, which pushes that image
 * onto a line of its own and the measured baseline several pixels down — so
 * all text was drawn lower than the box it belongs to. Inside a page that only
 * looks slightly off (a tick box sits above its line); at a page break the
 * last line was cut through, because the break is placed by the boxes.
 *
 * Only that measuring image is put back inline: the report's own images, and
 * every image in the app, keep their layout.
 */
function fixTextBaseline() {
  const ID = "pdf-text-baseline-fix";
  if (document.getElementById(ID)) return;
  const style = document.createElement("style");
  style.id = ID;
  style.textContent =
    'body > div > img[width="1"][height="1"] { display: inline !important; }';
  document.head.appendChild(style);
}

/**
 * Writes the report's number where the template leaves room for it (see
 * ReportNumber in PrintableReport), and takes it out again. A page drawn
 * without a number is the page as it always was.
 */
function printNumber(element: HTMLElement | null, reportNo: string | null | undefined): () => void {
  const slots = reportNo && element ? Array.from(element.querySelectorAll<HTMLElement>("[data-report-number]")) : [];
  for (const slot of slots) {
    const number = document.createElement("span");
    number.dir = "ltr";
    number.style.unicodeBidi = "isolate";
    number.textContent = reportNo!;
    slot.append("מספר דוח: ", number);
    slot.style.display = "block";
  }
  return () => slots.forEach((slot) => { slot.replaceChildren(); slot.style.display = "none"; });
}

/**
 * The number at the foot of every sheet, small, in the margin under the
 * content or under the template's footer. Part of the page's picture, so
 * what is read in the app is what is sent, and what is signed.
 */
const FOOT_NUMBER = { left: 48, bottom: 14, size: 10, color: "#64748b" };

export async function generateReportPdf(
  element: HTMLElement | null,
  fileName: string,
  options: PdfOptions = {},
): Promise<PdfResult> {
  const clear = printNumber(element, options.reportNo);
  try {
    return await drawReportPdf(element, fileName, options);
  } finally {
    clear();
  }
}

async function drawReportPdf(
  element: HTMLElement | null,
  fileName: string,
  options: PdfOptions,
): Promise<PdfResult> {
  if (!element) {
    console.error("[PDF] printRef is null — portal not mounted yet");
    throw new Error("PDF element not found");
  }
  if (!element.innerHTML.trim()) {
    console.error("[PDF] printRef.innerHTML is empty");
    throw new Error("PDF element is empty");
  }

  fixTextBaseline();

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

  // ── Running header and footer (opt-in) ───────────────────────────────────
  // A report may mark one element with [data-pdf-page-header] and one with
  // [data-pdf-page-footer]. Each is captured once, taken out of the sliced
  // content flow, and drawn on EVERY sheet: the header across the top and the
  // footer across the foot, like the letterhead of a printed document.
  //
  // The footer used to be stamped on the last page only, and there was no
  // running header at all. That suited a page that was as tall as its
  // content; now that every page is a sheet of A4 a report runs to several of
  // them, and a sheet carrying neither the banner nor the company's details
  // reads as a loose page that has fallen out of some other document.
  //
  // Both are small strips, captured once however many pages the report has —
  // nowhere near iOS Safari's canvas limits even at this scale — so unlike
  // the content slices there is no reason to cap them lower on a phone.
  const GAP_PX = 6;
  const copyOnly = onlyUnder(container);
  const captureStrip = async (el: HTMLElement | null, what: string) => {
    if (!el) return { canvas: null as HTMLCanvasElement | null, hpx: 0 };
    const hpx = Math.ceil(el.getBoundingClientRect().height);
    const canvas = await withDeadline(html2canvas(el, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      windowWidth: element.scrollWidth,
      width: element.scrollWidth,
      height: hpx,
      ignoreElements: copyOnly,
    }), CAPTURE_TIMEOUT_MS, `${what} capture`);
    return { canvas, hpx };
  };
  const headerEl = element.querySelector<HTMLElement>("[data-pdf-page-header]");
  const footerEl = element.querySelector<HTMLElement>("[data-pdf-page-footer]");
  // Both are captured while still in place and only then removed: a strip
  // captured after its neighbour has gone is captured in the wrong place.
  const { canvas: headerCanvas, hpx: headerHpx } = await captureStrip(headerEl, "header");
  const { canvas: footerCanvas, hpx: footerHpx } = await captureStrip(footerEl, "footer");
  // Out of the content flow, so neither is drawn inline in the slices too.
  if (headerEl) headerEl.style.display = "none";
  if (footerEl) footerEl.style.display = "none";
  if (headerEl || footerEl) {
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  }
  // What every sheet gives up at its head and at its foot: to a strip and the
  // gap beside it, or, where the report has no strip there, to a margin.
  //
  // The margin is there because a slice fills its sheet to the last pixel, and
  // paper has no such thing: a printer leaves some 4mm of every edge blank,
  // so the last row on a full page would be printed with its foot missing.
  // The first sheet needs none at its head — the layout opens with a padding
  // of its own — so only continuation sheets are pushed down by it.
  const MARGIN_PX     = 30; // ≈ 8mm
  const FOOT_INSET_PX = 12; // under the footer, which otherwise sits on the edge
  const headerBandPx = headerEl ? headerHpx + GAP_PX : MARGIN_PX;
  const footerBandPx = footerEl ? footerHpx + GAP_PX + FOOT_INSET_PX : MARGIN_PX;
  const reservedPx   = headerBandPx + footerBandPx;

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
  // The page is a sheet of A4 (see ./pdf-slices), not whatever this device can
  // hold in one capture — that is what printed one report as a single 1231mm
  // page on a desktop and as two pages of other heights on a phone. The caps
  // above stay as a ceiling, so a device that cannot rasterize a whole sheet
  // still gets a shorter slice rather than a blank one; an A4 slice is well
  // inside both, so in practice they no longer decide anything.
  //
  // The header and the footer run on every sheet, so every sheet gives up
  // their height, and the slice fills what is left between the two.
  const deviceMaxH = Math.min(MAX_H, Math.floor(MAX_PX / (elWidth * scale)));
  const PAGE_H     = Math.min(
    a4ContentHeightPx(reservedPx),
    Math.max(200, deviceMaxH - reservedPx),
  );

  // Content height without the (now hidden) header and footer.
  const contentHeight = headerEl || footerEl ? element.scrollHeight : elHeight;

  // ── What a page break must not cut through ───────────────────────────────
  // Offsets from the element's top; measured before any marginTop manipulation.
  const elTop = element.getBoundingClientRect().top;
  const rel   = (r: DOMRect): NoBreakCard => ({ top: r.top - elTop, bottom: r.bottom - elTop });
  // What the layout marks itself…
  // (a block marked "soft" is kept whole only when that is cheap, and what
  // is inside it is collected like anything else — see ./pdf-slices)
  const marked = Array.from(element.querySelectorAll<HTMLElement>(STRICT_NO_BREAK))
    .map((el) => rel(el.getBoundingClientRect()));
  const softNoBreaks = Array.from(element.querySelectorAll<HTMLElement>('[data-pdf-no-break="soft"]'))
    .map((el) => rel(el.getBoundingClientRect()));
  // …every other row, picture and line of text…
  const unmarked = unmarkedBoxes(element, PAGE_H, rel);
  // …and each heading together with what it introduces: the real headings,
  // and what the layout marks as one — the column headers of a table, the
  // band that opens a group of findings ([data-pdf-keep-with-next]).
  const keepers = Array.from(element.querySelectorAll<HTMLElement>("[data-pdf-keep-with-next], h1, h2, h3, h4, h5, h6"))
    .map((el) => rel(el.getBoundingClientRect()))
    .filter((b) => b.bottom - b.top > 0.5);
  const noBreaks = keepWithNext([...marked, ...unmarked], keepers, PAGE_H);

  // Framed boxes — tables, and bordered panels — which a page break closes
  // and reopens: see openFrames in ./pdf-slices.
  const elLeft = element.getBoundingClientRect().left;
  const frames: FrameBox[] = [];
  for (const el of Array.from(element.querySelectorAll<HTMLElement>("div, section, table, td, th"))) {
    const r = el.getBoundingClientRect();
    if (r.height < 8 || r.width < 40) continue;
    const cs = getComputedStyle(el);
    let rule: { color: string; width: number; ruledTop?: boolean; ruledBottom?: boolean } | null = null;
    const lw = parseFloat(cs.borderLeftWidth) || 0;
    const rw = parseFloat(cs.borderRightWidth) || 0;
    if (lw > 0 && rw > 0 && cs.borderLeftStyle !== "none" && cs.borderRightStyle !== "none") {
      const ruled = (w: string, st: string) => (parseFloat(w) || 0) > 0 && st !== "none";
      rule = {
        color: cs.borderLeftColor, width: lw,
        ruledTop: ruled(cs.borderTopWidth, cs.borderTopStyle),
        ruledBottom: ruled(cs.borderBottomWidth, cs.borderBottomStyle),
      };
    } else if (el.tagName === "TABLE") {
      // A table drawn by its cells' borders rather than its own.
      const cell = el.querySelector<HTMLElement>("td, th");
      const ccs = cell ? getComputedStyle(cell) : null;
      const cw = ccs ? parseFloat(ccs.borderBottomWidth) || parseFloat(ccs.borderTopWidth) || 0 : 0;
      if (ccs && cw > 0) rule = { color: parseFloat(ccs.borderBottomWidth) ? ccs.borderBottomColor : ccs.borderTopColor, width: cw };
    }
    if (!rule || /rgba\([^)]*,\s*0\)|transparent/.test(rule.color)) continue;
    frames.push({ top: r.top - elTop, bottom: r.bottom - elTop, left: r.left - elLeft, right: r.right - elLeft, ...rule });
  }

  // Positions of [data-pdf-page-break] elements — force a new page to start here.
  // A marker set to "soft" starts a page only if the part before it fitted one.
  const breakTops = (selector: string) => Array.from(element.querySelectorAll<HTMLElement>(selector))
    .map((el) => el.getBoundingClientRect().top - elTop);
  const pageBreaks     = breakTops('[data-pdf-page-break]:not([data-pdf-page-break="soft"])');
  const softPageBreaks = breakTops('[data-pdf-page-break="soft"]');

  const slices = computeSlices({ contentHeight, pageH: PAGE_H, noBreaks, pageBreaks, softPageBreaks, softNoBreaks, dropBlank: true });

  console.log(`[PDF] scale=${scale}, PAGE_H=${PAGE_H}px, slices=${slices.length}, total=${contentHeight}px, header=${headerHpx}px, footer=${footerHpx}px`);

  // Stamps and signatures, laid into the PDF from their own pixels rather
  // than through the page's picture (see ./pdf-crisp). Measured here, with
  // the header and footer already out of the flow and before the page is
  // slid about, against the same top as the breaks above. One in the header
  // or footer stays in that band's picture.
  const crisp = Array.from(element.querySelectorAll<HTMLImageElement>("img[data-pdf-crisp]"))
    .filter((img) => !img.closest("[data-pdf-page-header], [data-pdf-page-footer]"))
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

  // What lies wholly off each page. A page's picture is taken of the whole
  // report slid up behind a window one page tall, and html2canvas reads,
  // loads and draws all of it, on that page or not — in a report of twenty
  // findings, every finding and every photo twenty times over. In the copy
  // for each page, what lies wholly above or below the page is made
  // invisible (visibility, which moves nothing), and html2canvas passes it
  // by without looking inside. An element's reach counts everything inside
  // it, so a child that overflows its box into the page keeps it drawn.
  const boxes: { el: HTMLElement; parent: number; top: number; bottom: number }[] = [];
  const indexOf = new Map<Element, number>();
  for (const el of Array.from(element.querySelectorAll<HTMLElement>("*"))) {
    if (el.closest("[data-pdf-page-header], [data-pdf-page-footer]")) continue;
    const r = el.getBoundingClientRect();
    indexOf.set(el, boxes.length);
    el.setAttribute("data-pdf-box-id", String(boxes.length));
    boxes.push({ el, parent: el.parentElement ? indexOf.get(el.parentElement) ?? -1 : -1, top: r.top - elTop, bottom: r.bottom - elTop });
  }
  // Children come after their parents, so walking back widens each parent
  // to all it holds.
  for (let n = boxes.length - 1; n >= 0; n--) {
    const p = boxes[n].parent;
    if (p < 0) continue;
    boxes[p].top = Math.min(boxes[p].top, boxes[n].top);
    boxes[p].bottom = Math.max(boxes[p].bottom, boxes[n].bottom);
  }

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
      const off = (n: number) => boxes[n].bottom <= pageTop || boxes[n].top >= pageTop + pageH;
      // Only the outermost of what is off: what is inside it goes with it.
      const hideOff = new Set<string>();
      boxes.forEach((b, n) => { if (off(n) && (b.parent < 0 || !off(b.parent))) hideOff.add(String(n)); });

      const canvas = await withDeadline(html2canvas(container, {
        scale,
        backgroundColor: "#ffffff",
        useCORS:         true,
        windowWidth:     elWidth,
        width:           elWidth,
        height:          pageH,
        ignoreElements:  copyOnly,
        onclone: (doc) => {
          doc.querySelectorAll<HTMLElement>("img[data-pdf-crisp-id]").forEach((el) => {
            if (hide.has(el.getAttribute("data-pdf-crisp-id") ?? "")) el.style.visibility = "hidden";
          });
          if (hideOff.size) doc.querySelectorAll<HTMLElement>("[data-pdf-box-id]").forEach((el) => {
            if (hideOff.has(el.getAttribute("data-pdf-box-id") ?? "")) el.style.visibility = "hidden";
          });
        },
      }), CAPTURE_TIMEOUT_MS, `page ${i + 1} capture`);

      // ── Lay the sheet out ────────────────────────────────────────────────
      // One canvas per sheet, the size of the sheet: the header across the
      // top, this page's slice under it, the footer across the foot. The PDF
      // page is this one image, and so is the page the consultant reads in
      // the app before sending — so what is reviewed stays exactly what is
      // sent, banner and footer included. (When the footer was stamped into
      // the PDF on its own, the page shown in the app did not have it.)
      const sheet = document.createElement("canvas");
      sheet.width  = canvas.width;
      sheet.height = Math.round(canvas.width * A4_H_MM / A4_W_MM);
      const ctx = sheet.getContext("2d");
      if (!ctx) throw new Error("[PDF] no 2d context for the sheet");
      const k = sheet.width / elWidth; // canvas pixels per CSS pixel
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, sheet.width, sheet.height);

      if (headerCanvas) ctx.drawImage(headerCanvas, 0, 0, sheet.width, headerHpx * k);
      if (footerCanvas) ctx.drawImage(footerCanvas, 0, sheet.height - (footerHpx + FOOT_INSET_PX) * k, sheet.width, footerHpx * k);

      // The slice goes between the two bands at 1:1. A card taller than the
      // room between them is never cut (see ./pdf-slices), so a slice can
      // still overrun it; that one is scaled down to fit, and centred, rather
      // than clipped or drawn over the footer. Every other page draws at 1:1.
      const roomPx = sheet.height / k - reservedPx;
      const fit    = pageH > roomPx ? roomPx / pageH : 1;
      const drawW  = canvas.width * fit;
      const drawH  = canvas.height * fit;
      const headPx = headerEl || i > 0 ? headerBandPx : 0; // see MARGIN_PX
      const offX = (sheet.width - drawW) / 2;
      ctx.drawImage(canvas, offX, headPx * k, drawW, drawH);

      // Close what this sheet cuts through, and open what it continues.
      const open = openFrames(frames, pageTop, pageTop + pageH);
      const x0 = (sheet.width - drawW) / 2;
      const rule = (f: FrameBox, atFoot: boolean) => {
        const t = Math.max(1, Math.round(f.width * k * fit));
        ctx.fillStyle = f.color;
        ctx.fillRect(x0 + f.left * k * fit, atFoot ? headPx * k + drawH - t : headPx * k, (f.right - f.left) * k * fit, t);
      };
      open.top.forEach((f) => rule(f, false));
      open.bottom.forEach((f) => rule(f, true));

      if (options.reportNo) {
        ctx.save();
        ctx.direction = "ltr";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.font = `${FOOT_NUMBER.size * k}px Arial, sans-serif`;
        ctx.fillStyle = FOOT_NUMBER.color;
        ctx.fillText(options.reportNo, FOOT_NUMBER.left * k, sheet.height - FOOT_NUMBER.bottom * k);
        ctx.restore();
      }

      const imgData = sheet.toDataURL("image/jpeg", 0.95);

      // Where each stamp of this page falls on the sheet, in sheet pixels:
      // the slice is drawn at `fit`, from (offX, headPx).
      const placed = crispHere.map((c) => ({
        c,
        x: offX + c.box.x * k * fit,
        y: headPx * k + (c.box.y - pageTop) * k * fit,
        w: c.box.w * k * fit,
        h: c.box.h * k * fit,
      }));
      // The in-app preview is this same sheet, so it gets the stamps drawn
      // back in — at the sheet's resolution, which is all it shows.
      if (placed.length) {
        ctx.imageSmoothingQuality = "high";
        for (const p of placed) ctx.drawImage(p.c.img, p.x, p.y, p.w, p.h);
        pages.push(sheet.toDataURL("image/jpeg", 0.95));
      } else {
        pages.push(imgData);
      }
      const mmPerSheetPx = A4_W_MM / sheet.width;

      // Hand the pixels back at once. iOS Safari counts every live canvas
      // against one budget for the tab, and a long report would otherwise
      // hold two per page until the garbage collector got round to them.
      canvas.width = canvas.height = 0;
      sheet.width  = sheet.height  = 0;

      // Every page is the same sheet, so jsPDF's "correct the format to match
      // the orientation label" behaviour cannot fire any more: it used to swap
      // w/h on any slice wider than it was tall — a section that didn't fill a
      // page — and clip the right side of the content. 297mm is always taller
      // than 210mm.
      if (i === 0) {
        pdf = new jsPDF({
          orientation: "portrait",
          unit:        "mm",
          format:      [A4_W_MM, A4_H_MM],
        });
      } else {
        (pdf as any).addPage([A4_W_MM, A4_H_MM], "portrait");
      }

      pdf.addImage(imgData, "JPEG", 0, 0, A4_W_MM, A4_H_MM, undefined, "FAST");

      for (const p of placed) {
        pdf.addImage(
          p.c.data, p.c.format,
          p.x * mmPerSheetPx, p.y * mmPerSheetPx, p.w * mmPerSheetPx, p.h * mmPerSheetPx,
          `crisp-${p.c.id}`, "FAST",
        );
      }

      // Digits-only page indicator (see comment above showPageNumbers). It
      // sits at the foot of the sheet, the same place on every page: in the
      // bottom margin, or, on a report that has a footer, at the head of
      // the footer's own band. Above the band is the content's: a number
      // placed there was printed over the last line of a full page. A
      // footer on a numbered report therefore opens with some 22px of
      // padding for the number to stand in.
      if (showPageNumbers && slices.length > 1) {
        pdf.setFontSize(9);
        pdf.setTextColor(140, 140, 140);
        const numberY = footerEl ? A4_H_MM - footerBandPx * PX_TO_MM + 4 : A4_H_MM - 3.5;
        pdf.text(`${i + 1} / ${slices.length}`, A4_W_MM / 2, numberY, { align: "center" });
      }
    }
  } finally {
    // Always restore — even if html2canvas throws
    container.style.overflow = savedOverflow;
    container.style.height   = savedHeight;
    element.style.marginTop  = savedMarginTop;
    if (headerEl) headerEl.style.display = "";
    if (footerEl) footerEl.style.display = "";
    for (const c of crisp) c.img.removeAttribute("data-pdf-crisp-id");
    for (const b of boxes) b.el.removeAttribute("data-pdf-box-id");
  }

  // For a search in a document store, which cannot read the page's picture.
  if (options.reportNo) pdf.setProperties({ subject: options.reportNo });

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
