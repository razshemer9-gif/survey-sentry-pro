// The server's marking of a final PDF (supabase/functions/report-pdf/mark.ts).
import { describe, expect, it } from "vitest";
import { PDFDocument, rgb } from "pdf-lib";
import { jsPDF } from "jspdf";
import {
  bindingSignature, codeIsGenuine, contentFingerprint, markPdf, newCode, normalizeCode, readMarks, sha256Hex,
} from "../../../supabase/functions/report-pdf/mark";

const SECRET = "test-only-secret-0123456789abcdefghijklmnop";

/** A small "report" the way the app makes one: A4 pages carrying one picture each. */
async function sampleReport(pages = 2, seed = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawRectangle({ x: 60, y: 600, width: 400, height: 150, color: rgb(0.1 + seed * 0.01, 0.3, 0.6) });
    // A stand-in for the page image (tiny PNG so the fingerprint has image data).
    const png = Uint8Array.from(atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const img = await doc.embedPng(png);
    page.drawImage(img, { x: 0, y: 0, width: 595.28 - seed, height: 841.89 });
  }
  return doc.save();
}

/** A report made the way the app really makes one: jsPDF, one JPEG per A4 page. */
function jsPdfReport(pages = 2): Uint8Array {
  // A 1x1 white JPEG.
  const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [210, 297] });
  for (let i = 0; i < pages; i++) {
    if (i > 0) pdf.addPage([210, 297], "portrait");
    pdf.addImage(jpeg, "JPEG", 0, 0, 210, 297, undefined, "FAST");
    pdf.setFontSize(9);
    pdf.text(`${i + 1} / ${pages}`, 105, 293, { align: "center" });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

async function mark(bytes: Uint8Array, code: string) {
  const doc = await PDFDocument.load(bytes);
  const signature = await bindingSignature(SECRET, code, "v-1", "r-1");
  return markPdf(doc, bytes, { code, signature, versionId: "v-1", producedAt: new Date("2026-12-13T10:00:00Z") });
}

describe("reference codes", () => {
  it("are random, well formed, and carry a tag only the server can make", async () => {
    const a = await newCode(SECRET);
    const b = await newCode(SECRET);
    expect(a).toMatch(/^SB-[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{6}$/);
    expect(a).not.toBe(b);
    expect(await codeIsGenuine(SECRET, a)).toBe(true);
    expect(await codeIsGenuine("another-secret-0123456789abcdefghijkl", a)).toBe(false);
    const forged = a.slice(0, -1) + (a.endsWith("0") ? "1" : "0");
    expect(await codeIsGenuine(SECRET, forged)).toBe(false);
  });

  it("refuses to make codes without a real secret", async () => {
    await expect(newCode("")).rejects.toThrow();
    await expect(newCode("short")).rejects.toThrow();
  });

  it("reads the code back however it was copied out", () => {
    expect(normalizeCode("sb k3qx9·m2a7f·4tqf8z")).toBe("SB-K3QX9-M2A7F-4TQF8Z");
    expect(normalizeCode("SBK3QX9M2A7F4TQF8Z")).toBe("SB-K3QX9-M2A7F-4TQF8Z");
    expect(normalizeCode("nothing here")).toBeNull();
  });
});

describe("marking a final PDF", () => {
  it("puts the code on every page and in the file, and reads all of it back", async () => {
    const code = await newCode(SECRET);
    const { bytes, pages } = await mark(await sampleReport(3), code);
    expect(pages).toBe(3);
    const found = await readMarks(bytes);
    expect(found.parsed).toBe(true);
    expect(found.infoCode).toBe(code);
    expect(found.catalogCode).toBe(code);
    expect(found.catalogVersion).toBe("v-1");
    expect(found.catalogSignature).toBe(await bindingSignature(SECRET, code, "v-1", "r-1"));
    expect(found.pageCodes).toEqual([code]);
  });

  it("adds to the app's file instead of rewriting it, so only the addition travels back", async () => {
    const original = jsPdfReport(3);
    const code = await newCode(SECRET);
    const result = await mark(original, code);
    expect(result.appendedOnly).toBe(true);
    expect(result.appended.length).toBeLessThan(40_000);
    expect(result.bytes.length).toBe(original.length + result.appended.length);
    expect(result.bytes.subarray(0, original.length)).toEqual(original);
    const found = await readMarks(result.bytes);
    expect(found.infoCode).toBe(code);
    expect(found.catalogCode).toBe(code);
    expect(found.pageCodes).toEqual([code]);
    const reread = await PDFDocument.load(result.bytes);
    expect(reread.getPageCount()).toBe(3);
    expect(await contentFingerprint(reread)).toBe(await contentFingerprint(await PDFDocument.load(original)));
  });

  it("writes a whole file when the original uses cross-reference streams", async () => {
    const original = await sampleReport(1); // pdf-lib's default: object streams
    const code = await newCode(SECRET);
    const result = await mark(original, code);
    expect(result.appendedOnly).toBe(false);
    expect((await readMarks(result.bytes)).infoCode).toBe(code);
  });

  it("does not change what the pages show", async () => {
    const original = await sampleReport(2);
    const before = await contentFingerprint(await PDFDocument.load(original));
    const { bytes } = await mark(original, await newCode(SECRET));
    expect(await contentFingerprint(await PDFDocument.load(bytes))).toBe(before);
  });

  it("gives the same fingerprint for the same pages and a different one for different pages", async () => {
    const one = await contentFingerprint(await PDFDocument.load(await sampleReport(2, 0)));
    const again = await contentFingerprint(await PDFDocument.load(await sampleReport(2, 0)));
    const other = await contentFingerprint(await PDFDocument.load(await sampleReport(3, 0)));
    expect(again).toBe(one);
    expect(other).not.toBe(one);
  });

  it("survives a re-save by another program that keeps the file's structure", async () => {
    const code = await newCode(SECRET);
    const { bytes } = await mark(await sampleReport(1), code);
    const resaved = await (await PDFDocument.load(bytes)).save({ useObjectStreams: true });
    const found = await readMarks(resaved);
    expect(found.infoCode).toBe(code);
    expect(found.pageCodes).toEqual([code]);
  });

  it("loses the metadata but keeps the page mark when the pages are copied into a new file", async () => {
    const code = await newCode(SECRET);
    const { bytes } = await mark(await sampleReport(2), code);
    const src = await PDFDocument.load(bytes);
    const copy = await PDFDocument.create();
    for (const p of await copy.copyPages(src, src.getPageIndices())) copy.addPage(p);
    const found = await readMarks(await copy.save());
    expect(found.infoCode).toBeNull();
    expect(found.catalogCode).toBeNull();
    expect(found.pageCodes).toEqual([code]);
  });

  it("finds nothing in a PDF this system never marked", async () => {
    const found = await readMarks(await sampleReport(1));
    expect(found.infoCode).toBeNull();
    expect(found.pageCodes).toEqual([]);
    expect(found.rawCodes).toEqual([]);
  });

  it("does not crash on a file that is not a PDF", async () => {
    const found = await readMarks(new TextEncoder().encode("not a pdf SB-AAAAA-BBBBB-CCCCCC"));
    expect(found.parsed).toBe(false);
    expect(found.rawCodes).toEqual(["SB-AAAAA-BBBBB-CCCCCC"]);
  });

  it("hashes like sha256sum", async () => {
    expect(await sha256Hex("x")).toBe("2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881");
  });
});
