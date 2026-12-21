/**
 * A cover photograph, shrunk to what a list row shows.
 *
 * The row is 52 points square. The photograph it was given is the cover
 * itself, hundreds of kilobytes, decoded at full size for every row on the
 * screen. This is the same picture at three times the row's size, which is
 * as sharp as any phone draws it, and a few kilobytes.
 *
 * Resolves to undefined when the picture cannot be made — an image that will
 * not decode, or no canvas to draw on. A list then shows the type's icon, as
 * it does for a report with no cover at all.
 */
export const THUMB_SIZE = 156;

/** A decode that never answers must not hold up the work queued behind it. */
const DECODE_TIMEOUT_MS = 8_000;

export async function coverThumb(dataUrl: string, size = THUMB_SIZE): Promise<string | undefined> {
  try {
    if (typeof document === "undefined" || !dataUrl) return undefined;
    const img = await decode(dataUrl);
    if (!img) return undefined;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return undefined;
    const side = Math.min(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    // The middle square, as the row's object-cover showed it.
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    const out = canvas.toDataURL("image/jpeg", 0.72);
    // Free the canvas now: iOS counts canvas memory against the page.
    canvas.width = 0;
    canvas.height = 0;
    return out.startsWith("data:image/jpeg") ? out : undefined;
  } catch {
    return undefined;
  }
}

function decode(src: string): Promise<HTMLImageElement | undefined> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(undefined), DECODE_TIMEOUT_MS);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(undefined); };
    img.src = src;
  });
}
