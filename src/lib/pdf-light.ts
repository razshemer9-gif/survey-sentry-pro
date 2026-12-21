// A light copy of a drawn report PDF, for the server to mark.
//
// The server adds the final PDF's marks as a few bytes after the file (an
// incremental update), so it does not need the photographs to do it - only
// the file's structure. The light copy is the drawn file with every image's
// bytes replaced by the SHA-256 of those bytes: kilobytes instead of
// megabytes, so a final PDF is issued quickly even on a weak connection.
// The whole file follows in the background (lib/pdf-upload-queue.ts), and
// the server checks it against what it marked.

export interface OriginalShape {
  /** Bytes in the whole file. */
  length: number;
  /** Where its last cross-reference table starts. */
  prevXref: number;
  /** Whether its last byte is a line break. */
  endsWithEol: boolean;
}

export interface LightPdf {
  light: Uint8Array;
  shape: OriginalShape;
  /** SHA-256 of the whole file, so the server knows the upload is that file. */
  originalSha: string;
}

function latin1(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The shape the server needs, or null for a file that does not end with a classic table. */
export function shapeOf(original: Uint8Array): OriginalShape | null {
  const tail = latin1(original.subarray(Math.max(0, original.length - 2048)));
  const m = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!m) return null;
  const at = Number(m[1]);
  if (!Number.isSafeInteger(at) || at <= 0 || at >= original.length) return null;
  if (latin1(original.subarray(at, at + 4)) !== "xref") return null;
  const last = original[original.length - 1];
  return { length: original.length, prevXref: at, endsWithEol: last === 0x0a || last === 0x0d };
}

/**
 * Starts loading the PDF library (a chunk of its own) so that it is there by
 * the time the pages are drawn. Safe to call more than once.
 */
export function preloadLightPdf(): void {
  void import("pdf-lib").catch(() => undefined);
}

/** The light copy of `original`, or null when the file is not one this can lighten. */
export async function makeLightPdf(original: Uint8Array): Promise<LightPdf | null> {
  const shape = shapeOf(original);
  if (!shape) return null;
  const { PDFDocument, PDFName, PDFRawStream } = await import("pdf-lib");
  const doc = await PDFDocument.load(original, { updateMetadata: false });
  const enc = new TextEncoder();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) {
      const digest = enc.encode(await sha256Hex(obj.contents));
      doc.context.assign(ref, PDFRawStream.of(obj.dict.clone(doc.context), digest));
    }
  }
  const light = await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  return { light, shape, originalSha: await sha256Hex(original) };
}
