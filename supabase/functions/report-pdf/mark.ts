// Identifying a final report PDF - server side only.
//
// SERVER CODE. Nothing in this file is sent to the app or to any phone:
// how a document is marked, and how the mark is read back, lives here and
// in the owner's private notes, nowhere else.
//
// Two independent layers, so that losing one does not lose the trace:
//   1. In the page itself: a short reference code in very small, light
//      print, on every page, plus the same code as invisible text.
//   2. In the file: the code and a keyed signature in the document's
//      metadata (the Info dictionary and the document catalog).
// The code is random (no name, no id number), and the database maps it to
// the report, the version, the person who produced it and the time.
// A keyed tag (HMAC with a server secret) makes made-up codes detectable.
import {
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  TextRenderingMode,
  beginText,
  decodePDFRawStream,
  degrees,
  endText,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFontAndSize,
  setTextRenderingMode,
  showText,
  moveText,
} from "npm:pdf-lib@1.17.1";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32: no I, L, O, U
export const CODE_PATTERN = /SB-?([0-9A-HJKMNP-TV-Z]{5})-?([0-9A-HJKMNP-TV-Z]{5})-?([0-9A-HJKMNP-TV-Z]{6})/;

const enc = new TextEncoder();

function base32(bytes: Uint8Array, chars: number): string {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < chars) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length >= chars) break;
  }
  return out;
}

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

// pdf-lib keeps the document-information dictionary behind a private method.
function infoDict(doc: PDFDocument): PDFDict {
  return (doc as unknown as { getInfoDict(): PDFDict }).getInfoDict();
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function tagFor(secret: string, random: string): Promise<string> {
  return base32(await hmac(secret, `SB|${random}`), 6);
}

/** A new reference code: SB-XXXXX-XXXXX-TTTTTT (random part, then its keyed tag). */
export async function newCode(secret: string): Promise<string> {
  if (!secret || secret.length < 32) throw new Error("watermark secret is missing or too short");
  const random = base32(crypto.getRandomValues(new Uint8Array(8)), 10);
  const tag = await tagFor(secret, random);
  return `SB-${random.slice(0, 5)}-${random.slice(5)}-${tag}`;
}

/** The code in its one written form, or null if the text holds none. */
export function normalizeCode(text: string): string | null {
  const m = CODE_PATTERN.exec(text.toUpperCase().replace(/[\s·.]/g, ""));
  return m ? `SB-${m[1]}-${m[2]}-${m[3]}` : null;
}

/** True when the tag was made with our secret: the code was issued by this system. */
export async function codeIsGenuine(secret: string, code: string): Promise<boolean> {
  const c = normalizeCode(code);
  if (!c) return false;
  const [, a, b, tag] = c.split("-");
  return (await tagFor(secret, a + b)) === tag;
}

/** The signature kept in the file: binds the code to this exact version and report. */
export async function bindingSignature(secret: string, code: string, versionId: string, reportId: string): Promise<string> {
  return b64url(await hmac(secret, `${code}|${versionId}|${reportId}`));
}

/**
 * A fingerprint of what the pages show, independent of when or by whom the
 * file was put together: the page images, in order. Two PDFs made from the
 * same report as it stood carry the same images and so the same value, which
 * lets a repeated production reuse the stored file instead of storing a copy.
 */
export async function contentFingerprint(doc: PDFDocument): Promise<string> {
  const parts: Uint8Array[] = [];
  const objects = doc.context.enumerateIndirectObjects()
    .sort(([a], [b]) => a.objectNumber - b.objectNumber || a.generationNumber - b.generationNumber);
  for (const [, obj] of objects) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) {
      parts.push(obj.contents);
    }
  }
  parts.push(enc.encode(`pages:${doc.getPageCount()}`));
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; all[at++] = 0x1e; }
  return sha256Hex(all);
}

/**
 * The same idea for the light copy the app sends (made by the app's
 * lib/pdf-light.ts): each page image stands in as the SHA-256 of
 * its bytes. `light` says whether `doc` is that copy (its image streams hold
 * the digests) or a whole file (the digests are worked out here), so the
 * light copy and the file uploaded later give the same value.
 */
export async function lightFingerprint(doc: PDFDocument, light: boolean): Promise<string> {
  const digests: string[] = [];
  const objects = doc.context.enumerateIndirectObjects()
    .sort(([a], [b]) => a.objectNumber - b.objectNumber || a.generationNumber - b.generationNumber);
  for (const [, obj] of objects) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")) {
      digests.push(light ? latin1(obj.contents).trim() : await sha256Hex(obj.contents));
    }
  }
  return "light:" + await sha256Hex(`${digests.join(",")}|pages:${doc.getPageCount()}`);
}

/**
 * The file the mark is added to, when the server holds only a light copy of
 * it: its length, where its last cross-reference table starts, and whether
 * it ends with a line break. The app reads these from the file it keeps.
 */
export interface OriginalShape {
  length: number;
  prevXref: number;
  endsWithEol: boolean;
}

// Where the printed code sits. A4 is 595.28 x 841.89 pt; 1 mm = 2.835 pt.
// Up both outer edges of the sheet, in the margins no report layout uses,
// far enough in (5 mm) to survive a printer's unprintable border, so that
// trimming one edge does not lose it. Small and light enough not to be
// noticed in reading; size and gray were chosen by a print-and-scan
// simulation (200 dpi, blur, noise, JPEG) after which the code still reads.
export const MARK_LAYOUT = {
  size: 4.5,          // pt (about 1.6 mm high)
  gray: 0.5,          // 0 = black, 1 = white
  edgeX: 14.2,        // pt between the side edge and the letters (5 mm)
  fromBottom: 200,    // pt from the bottom where the left line starts (about 70 mm)
};

export interface MarkResult {
  /** The whole marked file: the original bytes followed by `appended`. */
  bytes: Uint8Array;
  /**
   * What was added after the original. When `appendedOnly` is true the file
   * is exactly original + appended (a standard PDF incremental update), so
   * the app, which already holds the original, needs only these few bytes
   * back - half the network traffic of returning the whole file.
   */
  appended: Uint8Array;
  appendedOnly: boolean;
  pages: number;
}

type Snapshot = Map<string, { obj: unknown; sig: string }>;

function objectSignature(obj: unknown): string {
  // A stream's bytes never change in place here; its dictionary might.
  if (obj instanceof PDFRawStream) return `stream:${obj.dict.toString()}`;
  return String(obj);
}

function snapshot(doc: PDFDocument): Snapshot {
  const snap: Snapshot = new Map();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    snap.set(`${ref.objectNumber} ${ref.generationNumber}`, { obj, sig: objectSignature(obj) });
  }
  return snap;
}

/** Offset of the cross-reference section the file ends with, if it is a classic table. */
function lastXrefTable(original: Uint8Array): number | null {
  const tail = latin1(original.subarray(Math.max(0, original.length - 2048)));
  const m = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!m) return null;
  const at = Number(m[1]);
  if (!Number.isSafeInteger(at) || at <= 0 || at >= original.length) return null;
  return latin1(original.subarray(at, at + 4)) === "xref" ? at : null;
}

function objectBytes(obj: { sizeInBytes(): number; copyBytesInto(b: Uint8Array, o: number): number }): Uint8Array {
  const b = new Uint8Array(obj.sizeInBytes());
  obj.copyBytesInto(b, 0);
  return b;
}

/** A PDF incremental update holding the objects that changed since `before`. */
function incrementalUpdate(doc: PDFDocument, before: Snapshot, original: OriginalShape): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? enc.encode(b) : b;
    chunks.push(bytes);
    length += bytes.length;
  };
  push(original.endsWithEol ? "" : "\n");

  const offsets: Array<[number, number, number]> = []; // number, generation, offset
  const objects = doc.context.enumerateIndirectObjects()
    .sort(([a], [b]) => a.objectNumber - b.objectNumber);
  for (const [ref, obj] of objects) {
    const was = before.get(`${ref.objectNumber} ${ref.generationNumber}`);
    if (was && was.obj === obj && was.sig === objectSignature(obj)) continue;
    offsets.push([ref.objectNumber, ref.generationNumber, original.length + length]);
    push(`${ref.objectNumber} ${ref.generationNumber} obj\n`);
    push(objectBytes(obj as never));
    push("\nendobj\n");
  }

  const xrefAt = original.length + length;
  push("xref\n");
  for (let i = 0; i < offsets.length;) {
    let j = i;
    while (j + 1 < offsets.length && offsets[j + 1][0] === offsets[j][0] + 1) j++;
    push(`${offsets[i][0]} ${j - i + 1}\n`);
    for (let k = i; k <= j; k++) {
      push(`${String(offsets[k][2]).padStart(10, "0")} ${String(offsets[k][1]).padStart(5, "0")} n \n`);
    }
    i = j + 1;
  }
  const t = doc.context.trailerInfo;
  const trailer = doc.context.obj({});
  trailer.set(PDFName.of("Size"), doc.context.obj(doc.context.largestObjectNumber + 1));
  if (t.Root) trailer.set(PDFName.of("Root"), t.Root);
  if (t.Info) trailer.set(PDFName.of("Info"), t.Info);
  if (t.ID) trailer.set(PDFName.of("ID"), t.ID);
  trailer.set(PDFName.of("Prev"), doc.context.obj(original.prevXref));
  push(`trailer\n${trailer.toString()}\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** The shape of a whole file at hand, or null when it does not end with a classic table. */
export function shapeOf(original: Uint8Array): OriginalShape | null {
  const prevXref = lastXrefTable(original);
  if (prevXref === null) return null;
  const last = original[original.length - 1];
  return { length: original.length, prevXref, endsWithEol: last === 0x0a || last === 0x0d };
}

/**
 * Mark a finished report. The pages are not redrawn: the marks are added on
 * top, and everything the consultant reviewed stays exactly as it was.
 * `original` must be the bytes `doc` was loaded from - or, for a light copy,
 * the shape of the whole file the app holds (then only `appended` is
 * meaningful: the app puts it after its file).
 */
export async function markPdf(
  doc: PDFDocument,
  original: Uint8Array | OriginalShape,
  opts: { code: string; signature: string; versionId: string; producedAt: Date },
): Promise<MarkResult> {
  const whole = original instanceof Uint8Array ? original : null;
  const shape = whole ? shapeOf(whole) : original as OriginalShape;
  if (!whole && !shape) throw new Error("light copy without the file's shape");
  const before = shape === null ? null : snapshot(doc);

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const printed = opts.code.replace(/-/g, "·").replace(/^SB·/, "SB ");
  const pages = doc.getPages();
  for (const page of pages) {
    const { width, height } = page.getSize();
    const ink = rgb(MARK_LAYOUT.gray, MARK_LAYOUT.gray, MARK_LAYOUT.gray);
    // Layer 1a: the printed code, up the left margin...
    page.drawText(printed, {
      x: MARK_LAYOUT.edgeX + MARK_LAYOUT.size, y: Math.min(MARK_LAYOUT.fromBottom, height / 3),
      size: MARK_LAYOUT.size, font, color: ink, rotate: degrees(90),
    });
    // ...and down the right margin, higher up the page.
    page.drawText(printed, {
      x: width - MARK_LAYOUT.edgeX - MARK_LAYOUT.size, y: Math.min(height - 120, height * 0.62),
      size: MARK_LAYOUT.size, font, color: ink, rotate: degrees(-90),
    });
    // Layer 1b: the code as invisible text - found by a search in any PDF
    // reader, never drawn.
    const fontKey = page.node.newFontDictionary(font.name, font.ref);
    page.pushOperators(
      pushGraphicsState(),
      beginText(),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setFontAndSize(fontKey, 6),
      moveText(40, 6),
      showText(font.encodeText(opts.code)),
      endText(),
      popGraphicsState(),
    );
  }

  // Layer 2: in the file.
  const info = infoDict(doc);
  info.set(PDFName.of("SBRef"), PDFString.of(opts.code));
  const mark = doc.context.obj({});
  mark.set(PDFName.of("Ref"), PDFString.of(opts.code));
  mark.set(PDFName.of("V"), PDFString.of(opts.versionId));
  mark.set(PDFName.of("Sig"), PDFString.of(opts.signature));
  doc.catalog.set(PDFName.of("SBMark"), doc.context.register(mark));
  // The file identifier most tools copy forward when they rewrite a file.
  const idHex = (await sha256Hex(opts.code)).slice(0, 32);
  doc.context.trailerInfo.ID = doc.context.obj([PDFHexString.of(idHex), PDFHexString.of(idHex)]);
  doc.setModificationDate(opts.producedAt);

  if (before && shape) {
    // Flush pdf-lib's pending work (embedded font, content streams) first.
    await doc.flush();
    const appended = incrementalUpdate(doc, before, shape);
    if (!whole) return { bytes: appended, appended, appendedOnly: true, pages: pages.length };
    const bytes = new Uint8Array(whole.length + appended.length);
    bytes.set(whole, 0);
    bytes.set(appended, whole.length);
    return { bytes, appended, appendedOnly: true, pages: pages.length };
  }
  // A file this code did not expect (cross-reference streams): write it whole.
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, appended: bytes, appendedOnly: false, pages: pages.length };
}

// ── Reading a mark back (owner's check) ─────────────────────────────────

export interface FoundMarks {
  infoCode: string | null;
  catalogCode: string | null;
  catalogVersion: string | null;
  catalogSignature: string | null;
  pageCodes: string[];
  rawCodes: string[];
  parsed: boolean;
}

function latin1(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}

function stringsIn(content: string): string {
  const out: string[] = [];
  for (const m of content.matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
    const hex = m[1].replace(/\s/g, "");
    let t = "";
    for (let i = 0; i + 1 < hex.length; i += 2) t += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
    out.push(t);
  }
  for (const m of content.matchAll(/\(((?:\\.|[^\\)])*)\)/g)) out.push(m[1]);
  return out.join(" ");
}

function textOf(v: unknown): string | null {
  if (v instanceof PDFString || v instanceof PDFHexString) return v.decodeText();
  return null;
}

/** The code in a loaded file's metadata layers (the document info and the catalog). */
export function fileCodes(doc: PDFDocument): { info: string | null; catalog: string | null } {
  const mark = doc.catalog.lookupMaybe(PDFName.of("SBMark"), PDFDict);
  return {
    info: normalizeCode(textOf(infoDict(doc).get(PDFName.of("SBRef"))) ?? ""),
    catalog: mark ? normalizeCode(textOf(mark.get(PDFName.of("Ref"))) ?? "") : null,
  };
}

/** Every trace of a code in a PDF, from each layer separately. */
export async function readMarks(bytes: Uint8Array): Promise<FoundMarks> {
  const found: FoundMarks = {
    infoCode: null, catalogCode: null, catalogVersion: null, catalogSignature: null,
    pageCodes: [], rawCodes: [], parsed: false,
  };
  const raw = latin1(bytes);
  for (const m of raw.matchAll(new RegExp(CODE_PATTERN.source, "g"))) {
    const c = normalizeCode(m[0]);
    if (c && !found.rawCodes.includes(c)) found.rawCodes.push(c);
  }
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false });
  } catch {
    return found;
  }
  found.parsed = true;
  found.infoCode = normalizeCode(textOf(infoDict(doc).get(PDFName.of("SBRef"))) ?? "");
  const mark = doc.catalog.lookupMaybe(PDFName.of("SBMark"), PDFDict);
  if (mark) {
    found.catalogCode = normalizeCode(textOf(mark.get(PDFName.of("Ref"))) ?? "");
    found.catalogVersion = textOf(mark.get(PDFName.of("V")));
    found.catalogSignature = textOf(mark.get(PDFName.of("Sig")));
  }
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const streams: unknown[] = [];
    if (contents instanceof PDFRawStream) streams.push(contents);
    else if (contents && "asArray" in (contents as object)) {
      for (const ref of (contents as { asArray(): unknown[] }).asArray()) streams.push(doc.context.lookup(ref as never));
    }
    for (const s of streams) {
      if (!(s instanceof PDFRawStream)) continue;
      let text: string;
      try { text = latin1(decodePDFRawStream(s).decode()); } catch { continue; }
      const c = normalizeCode(stringsIn(text).replace(/·/g, "-").replace(/SB /g, "SB-"));
      if (c && !found.pageCodes.includes(c)) found.pageCodes.push(c);
    }
  }
  return found;
}
