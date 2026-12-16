// The light copy of a drawn PDF (lib/pdf-light.ts) and the server marking it
// (supabase/functions/report-pdf/mark.ts): the drawn file followed by what
// the server sends back must be the final, marked file.
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { jsPDF } from "jspdf";
import { makeLightPdf, shapeOf } from "./pdf-light";
import {
  bindingSignature, lightFingerprint, markPdf, newCode, readMarks,
} from "../../supabase/functions/report-pdf/mark";

const SECRET = "test-only-secret-0123456789abcdefghijklmnop";

// A 1x1 white JPEG; each page's copy gets a comment segment of noise, so each
// page carries real, different bytes (jsPDF embeds JPEG bytes as they are).
const JPEG = Uint8Array.from(atob(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA="),
  (c) => c.charCodeAt(0));

function noisyJpeg(seed: number): Uint8Array {
  const payload = 60_000;
  const out = new Uint8Array(JPEG.length + 4 + payload);
  out.set(JPEG.subarray(0, 2), 0); // SOI
  out.set([0xff, 0xfe, ((payload + 2) >> 8) & 0xff, (payload + 2) & 0xff], 2); // COM
  let x = seed;
  for (let k = 0; k < payload; k++) { x = (x * 1103515245 + 12345) & 0x7fffffff; out[6 + k] = 0x20 + (x % 90); }
  out.set(JPEG.subarray(2), 6 + payload);
  return out;
}

/** A report made the way the app makes one: jsPDF, one JPEG per A4 page. */
function jsPdfReport(pages: number, seed = 1): Uint8Array {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: [210, 297] });
  for (let i = 0; i < pages; i++) {
    if (i > 0) pdf.addPage([210, 297], "portrait");
    pdf.addImage(noisyJpeg(seed * 1000 + i), "JPEG", 0, 0, 210, 297, `p${seed}-${i}`, "NONE");
    pdf.setFontSize(9);
    pdf.text(`${i + 1} / ${pages}`, 105, 293, { align: "center" });
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}

describe("light copy of a drawn PDF", () => {
  it("is far smaller and keeps the file's structure", async () => {
    const original = jsPdfReport(3);
    const light = await makeLightPdf(original);
    expect(light).not.toBeNull();
    expect(light!.light.length).toBeLessThan(original.length / 4);
    expect(light!.shape).toEqual(shapeOf(original));
    const doc = await PDFDocument.load(light!.light);
    expect(doc.getPageCount()).toBe(3);
  });

  it("marked by the server, joined to the drawn file, gives a whole marked PDF", async () => {
    const original = jsPdfReport(4);
    const light = (await makeLightPdf(original))!;
    const lightDoc = await PDFDocument.load(light.light, { updateMetadata: false });
    const content = await lightFingerprint(lightDoc, true);
    const code = await newCode(SECRET);
    const versionId = crypto.randomUUID();
    const marked = await markPdf(lightDoc, light.shape, {
      code, versionId, producedAt: new Date(), signature: await bindingSignature(SECRET, code, versionId, "r1"),
    });
    expect(marked.appendedOnly).toBe(true);

    const full = new Uint8Array(original.length + marked.appended.length);
    full.set(original, 0);
    full.set(marked.appended, original.length);
    const marks = await readMarks(full);
    expect(marks.parsed).toBe(true);
    expect(marks.infoCode).toBe(code);
    expect(marks.catalogCode).toBe(code);
    expect(marks.pageCodes).toEqual([code]);

    // The whole file, as uploaded later, has the same pages as the light copy said.
    const whole = await PDFDocument.load(full, { updateMetadata: false });
    expect(whole.getPageCount()).toBe(4);
    expect(await lightFingerprint(whole, false)).toBe(content);
  });

  it("a different drawing does not pass for the one that was marked", async () => {
    const a = (await makeLightPdf(jsPdfReport(2, 1)))!;
    const b = jsPdfReport(2, 2);
    const fpA = await lightFingerprint(await PDFDocument.load(a.light), true);
    const fpB = await lightFingerprint(await PDFDocument.load(b), false);
    expect(fpA).not.toBe(fpB);
  });

  it("a file without a classic cross-reference table is not lightened (it is sent whole)", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const objectStreams = await doc.save({ useObjectStreams: true });
    expect(await makeLightPdf(objectStreams)).toBeNull();
  });
});
