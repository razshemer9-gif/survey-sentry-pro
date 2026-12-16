/**
 * Images placed in the PDF on their own, at their own resolution.
 *
 * Every page of a report is a picture of the page: the Hebrew is drawn by the
 * browser, and the PDF only holds that picture. On a phone the picture is taken
 * at 1.5x — it cannot be taken any finer without the phone giving up (see
 * pdf-generate) — so a stamp a few centimetres wide came out of it with its
 * small print smeared past reading: the licence number, the dates.
 *
 * A stamp is a picture already, and a sharper one than the page. So an image
 * marked [data-pdf-crisp] is left out of the page's picture and laid into the
 * PDF separately, in exactly the place it occupied, from its own pixels.
 */

export interface Box { x: number; y: number; w: number; h: number }

/**
 * Where an image's pixels actually fall inside its content box — the whole
 * box when it keeps its own proportions, which is how the reports size them,
 * and centred within it if it ever does not.
 */
export function containRect(box: Box, naturalW: number, naturalH: number): Box {
  if (!(naturalW > 0) || !(naturalH > 0) || !(box.w > 0) || !(box.h > 0)) return box;
  const s = Math.min(box.w / naturalW, box.h / naturalH);
  const w = naturalW * s;
  const h = naturalH * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/**
 * Whether an image lies wholly on one page. One cut through by a page break
 * stays in the page's picture as before — half a stamp laid in on its own
 * would be worse than a soft one.
 */
export function withinSlice(box: Box, top: number, height: number): boolean {
  return box.y >= top && box.y + box.h <= top + height;
}

/** The image as a data URL jsPDF can embed, and the format to tell it. */
export function embeddable(img: HTMLImageElement): { data: string; format: "JPEG" | "PNG" } | null {
  const src = img.currentSrc || img.src;
  if (/^data:image\/jpe?g/i.test(src)) return { data: src, format: "JPEG" };
  if (/^data:image\/png/i.test(src)) return { data: src, format: "PNG" };
  // Anything else (a stored link, a WebP) is redrawn as PNG. A link served
  // without CORS cannot be read back; that image simply stays in the page's
  // picture, as it always was.
  try {
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    return { data: c.toDataURL("image/png"), format: "PNG" };
  } catch {
    return null;
  }
}
