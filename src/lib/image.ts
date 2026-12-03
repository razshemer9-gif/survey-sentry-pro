/**
 * Convert a File (image) into a downscaled JPEG dataURL for storage.
 *
 * A report carries its photographs inside it, so these numbers are what the
 * database fills up with — and they were set well above what a report
 * actually prints. A finding's photograph is laid out about 363pt wide and
 * the page is rasterised at 2x, so 726 x 968 pixels is everything that ever
 * reaches the PDF. At 1600 the long edge was more than twice that: a typical
 * site photograph came to 449KB, of which the page used barely a third.
 *
 * 1200 still leaves more pixels than the page can print, and takes the same
 * photograph to 134KB. Checked side by side at print size, and magnified on
 * the finest detail in the frame — lettering on a label across the room —
 * the two are indistinguishable.
 */
export async function fileToCompressedDataUrl(
  file: File,
  maxDim = 1200,
  quality = 0.72,
): Promise<string> {
  const dataUrl = await readAsDataURL(file);
  const img = await loadImage(dataUrl);

  let { width, height } = img;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  width = Math.round(width * scale);
  height = Math.round(height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function cropImageDataUrl(src: string, w: number, h: number): Promise<string> {
  return loadImage(src).then((img) => {
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const sw = img.naturalWidth * scale, sh = img.naturalHeight * scale;
    ctx.drawImage(img, (w - sw) / 2, (h - sh) / 2, sw, sh);
    return canvas.toDataURL("image/jpeg", 0.88);
  });
}

/**
 * Rotate an image dataURL by a multiple of 90° (canvas-based, no dependency).
 * Used to fix photos that display sideways/upside-down.
 */
export function rotateImageDataUrl(src: string, degrees: 90 | -90 | 180): Promise<string> {
  return loadImage(src).then((img) => {
    const canvas = document.createElement("canvas");
    const swap = degrees === 90 || degrees === -90;
    canvas.width = swap ? img.naturalHeight : img.naturalWidth;
    canvas.height = swap ? img.naturalWidth : img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return canvas.toDataURL("image/jpeg", 0.88);
  });
}

/**
 * Cut a rectangle out of an image, given in the image's own pixels.
 *
 * A close crop comes out small, and a report lays a photo out at its own
 * size when it is enlarged — so the result is brought back up towards
 * `minLong` on its long edge (at most threefold), or the crop that was
 * meant to make a detail bigger would print it smaller.
 */
export function cropToRect(
  src: string,
  rect: { x: number; y: number; w: number; h: number },
  quality = 0.88,
  minLong = 1000,
): Promise<string> {
  return loadImage(src).then((img) => {
    const x = Math.max(0, Math.round(rect.x));
    const y = Math.max(0, Math.round(rect.y));
    const w = Math.max(1, Math.min(img.naturalWidth - x, Math.round(rect.w)));
    const h = Math.max(1, Math.min(img.naturalHeight - y, Math.round(rect.h)));
    const up = Math.min(3, Math.max(1, minLong / Math.max(w, h)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * up); canvas.height = Math.round(h * up);
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  });
}

export function formatHebrewDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatCurrency(n: number): string {
  return new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS", maximumFractionDigits: 0 }).format(n || 0);
}
