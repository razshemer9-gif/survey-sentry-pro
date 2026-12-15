/**
 * A PDF's pages as images, so a plan can be marked up with the same editor
 * as a photo (PhotoEditor). The PDF reader is loaded only here, only when a
 * PDF is opened in the projects module: the reports app never loads it.
 */
export interface PdfPage {
  /** 1-based. */
  page: number;
  dataUrl: string;
  width: number;
  height: number;
}

/** The long edge of a rendered page, in pixels: sharp on a phone, not huge. */
const LONG_EDGE = 2400;

export async function pdfPageCount(data: ArrayBuffer): Promise<number> {
  const doc = await load(data);
  try {
    return doc.numPages;
  } finally {
    void doc.destroy();
  }
}

export async function renderPdfPage(data: ArrayBuffer, pageNo: number): Promise<PdfPage> {
  const doc = await load(data);
  try {
    const page = await doc.getPage(pageNo);
    const base = page.getViewport({ scale: 1 });
    const scale = LONG_EDGE / Math.max(base.width, base.height);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return { page: pageNo, dataUrl: canvas.toDataURL("image/jpeg", 0.9), width: canvas.width, height: canvas.height };
  } finally {
    void doc.destroy();
  }
}

async function load(data: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // A copy: the reader takes the buffer over, and the caller keeps its own.
  return pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
}
