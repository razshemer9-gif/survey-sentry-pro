// The one road to a final PDF (lib/final-pdf), with the server stubbed.
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SurveyReport } from "../types";

const state = {
  push: "synced" as string,
  saved: [] as SurveyReport[],
  stored: undefined as SurveyReport | undefined,
  woken: 0,
  fetches: [] as { url: string; headers: Record<string, string>; body: Uint8Array }[],
  respond: null as null | ((body: Uint8Array) => Response),
  /** What the server answers when asked for a number. */
  reserve: null as null | (() => Response),
  reserved: 0,
};

vi.mock("../supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "jwt-of-the-user" } } }) } },
}));
vi.mock("../supabase-config", () => ({ supabaseConfig: { ok: true, url: "https://test-project.supabase.co", key: "publishable" } }));
vi.mock("../storage", () => ({
  saveReport: async (r: SurveyReport) => { const s = { ...r, updatedAt: 4242 }; state.saved.push(s); return s; },
}));
vi.mock("../offline-db", () => ({ getCachedReport: async () => state.stored }));
vi.mock("../current-user", () => ({ currentUserId: async () => "u1" }));
vi.mock("../sync-engine", () => ({ pushReportNow: async () => state.push }));

const { produceFinalPdf, FinalPdfRefused } = await import("../final-pdf");

const ready = {
  id: "r1", createdAt: 1, updatedAt: 1, surveyType: "general_safety", placeName: "אתר", address: "רחוב 1",
  clientName: "", surveyDate: "2026-12-13", generalNotes: "",
  items: [{ id: "i", title: "ליקוי", status: "non_compliant", notes: "", estimatedCost: 0, fieldNotes: "נמצא" }],
} as SurveyReport;
const empty = { ...ready, placeName: "", address: "", items: [] } as SurveyReport;

const drawnBytes = new TextEncoder().encode("%PDF-1.3 drawn on the phone\n%%EOF\n");
const draw = vi.fn(async (_no: string | null) => ({ file: new File([drawnBytes], "r.pdf", { type: "application/pdf" }), pages: ["p1"] }));
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

beforeEach(() => {
  state.push = "synced"; state.saved = []; state.stored = undefined; state.fetches = []; state.respond = null; state.reserved = 0; draw.mockClear();
  state.reserve = () => new Response(JSON.stringify({ report_no: "SH-2026-00042" }));
  state.woken = 0;
  globalThis.fetch = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toContain("forceFunctionRegion=ap-southeast-2");
    url = url.replace("&forceFunctionRegion=ap-southeast-2", "");
    if (url.endsWith("action=wake")) { state.woken++; expect(init.method).toBe("GET"); return new Response("", { status: 405 }); }
    if (url.endsWith("action=reserve")) { state.reserved++; return state.reserve!(); }
    const body = init.body as Uint8Array;
    state.fetches.push({ url, headers: init.headers as Record<string, string>, body });
    return state.respond!(body);
  }) as unknown as typeof fetch;
});

describe("produceFinalPdf", () => {
  it("refuses a Worker's incomplete report before drawing or sending anything", async () => {
    await expect(produceFinalPdf({ report: empty, restricted: true, draw })).rejects.toBeInstanceOf(FinalPdfRefused);
    expect(draw).not.toHaveBeenCalled();
    expect(state.saved).toHaveLength(0);
    expect(state.fetches).toHaveLength(0);
  });

  it("lets an owner or admin produce an incomplete report (the server keeps and marks it)", async () => {
    const tail = new TextEncoder().encode("\n1 0 obj\n<<>>\nendobj\n");
    state.respond = () => new Response(tail, { headers: {
      "x-pdf-mode": "append", "x-pdf-sha256": sha(new Uint8Array([...drawnBytes, ...tail])), "x-pdf-version-no": "1" } });
    const out = await produceFinalPdf({ report: empty, restricted: false, draw });
    expect(out.versionNo).toBe(1);
  });

  it("saves the report, sends the drawn pages with the saved copy's time, and joins the answer", async () => {
    const tail = new TextEncoder().encode("\n9 0 obj\n<< /SB 1 >>\nendobj\n");
    const final = new Uint8Array([...drawnBytes, ...tail]);
    state.respond = () => new Response(tail, { headers: { "x-pdf-mode": "append", "x-pdf-sha256": sha(final), "x-pdf-version-no": "3" } });
    const out = await produceFinalPdf({ report: ready, restricted: true, draw });
    expect(state.saved).toHaveLength(1);
    const call = state.fetches[0];
    expect(state.woken).toBe(1);
    expect(call.url).toBe("https://test-project.supabase.co/functions/v1/report-pdf?action=finalize");
    expect(call.headers.Authorization).toBe("Bearer jwt-of-the-user");
    expect(call.headers["x-report-id"]).toBe("r1");
    expect(call.headers["x-report-updated-at"]).toBe("4242");
    const got = await new Promise<Uint8Array>((res) => {
      const fr = new FileReader(); fr.onload = () => res(new Uint8Array(fr.result as ArrayBuffer)); fr.readAsArrayBuffer(out.file);
    });
    expect(got).toEqual(final);
    expect(out.versionNo).toBe(3);
    expect(out.pages).toEqual(["p1"]);
  });

  it("never hands over a file that is not the one the server kept", async () => {
    state.respond = () => new Response(new Uint8Array([1, 2, 3]), { headers: { "x-pdf-mode": "append", "x-pdf-sha256": "0".repeat(64) } });
    await expect(produceFinalPdf({ report: ready, restricted: true, draw })).rejects.toThrow(/intact/);
  });

  it("gives no PDF when the server refuses, and says why", async () => {
    state.respond = () => new Response(JSON.stringify({ error: "incomplete", message: "חסר: כתובת", missing: ["כתובת"] }), { status: 422 });
    await expect(produceFinalPdf({ report: ready, restricted: true, draw })).rejects.toMatchObject({ message: "חסר: כתובת", missing: ["כתובת"] });
  });

  it("gives no PDF when the storage step failed on the server", async () => {
    state.respond = () => new Response(JSON.stringify({ error: "server_error" }), { status: 500 });
    await expect(produceFinalPdf({ report: ready, restricted: false, draw })).rejects.toThrow();
  });

  it("needs the report on the server first: offline means no final PDF", async () => {
    state.push = "offline";
    await expect(produceFinalPdf({ report: ready, restricted: true, draw })).rejects.toBeInstanceOf(FinalPdfRefused);
    expect(state.fetches).toHaveLength(0);
  });

  it("does not save again a report already stored as it stands (no second upload of the report)", async () => {
    state.stored = { ...ready, updatedAt: 777 };
    const tail = new TextEncoder().encode("\n1 0 obj\n<<>>\nendobj\n");
    state.respond = () => new Response(tail, { headers: {
      "x-pdf-mode": "append", "x-pdf-sha256": sha(new Uint8Array([...drawnBytes, ...tail])), "x-pdf-version-no": "1" } });
    await produceFinalPdf({ report: { ...ready, updatedAt: 1 }, restricted: true, draw });
    expect(state.saved).toHaveLength(0);
    expect(state.fetches[0].headers["x-report-updated-at"]).toBe("777");
  });

  it("saves a report that changed since it was stored", async () => {
    state.stored = { ...ready, updatedAt: 777, generalNotes: "ישן" };
    const tail = new TextEncoder().encode("\n1 0 obj\n<<>>\nendobj\n");
    state.respond = () => new Response(tail, { headers: {
      "x-pdf-mode": "append", "x-pdf-sha256": sha(new Uint8Array([...drawnBytes, ...tail])), "x-pdf-version-no": "1" } });
    await produceFinalPdf({ report: { ...ready, generalNotes: "חדש" }, restricted: true, draw });
    expect(state.saved).toHaveLength(1);
    expect(state.fetches[0].headers["x-report-updated-at"]).toBe("4242");
  });

  const answer = () => {
    const tail = new TextEncoder().encode("\n1 0 obj\n<<>>\nendobj\n");
    state.respond = () => new Response(tail, { headers: {
      "x-pdf-mode": "append", "x-pdf-sha256": sha(new Uint8Array([...drawnBytes, ...tail])), "x-pdf-version-no": "1" } });
  };

  it("asks for the number before the first PDF is drawn, prints it and sends it with the file", async () => {
    answer();
    const out = await produceFinalPdf({ report: ready, restricted: true, draw });
    expect(state.reserved).toBe(1);
    expect(draw).toHaveBeenCalledWith("SH-2026-00042");
    expect(state.fetches[0].headers["x-report-number"]).toBe("SH-2026-00042");
    expect(out.reportNo).toBe("SH-2026-00042");
  });

  it("prints a number it already knows without asking again", async () => {
    answer();
    await produceFinalPdf({ report: ready, reportNo: "SH-2026-00007", restricted: true, draw });
    expect(state.reserved).toBe(0);
    expect(draw).toHaveBeenCalledWith("SH-2026-00007");
    expect(state.fetches[0].headers["x-report-number"]).toBe("SH-2026-00007");
  });

  it.each(["education_safety", "welfare_inspection"] as const)("never numbers an institutional report (%s)", async (surveyType) => {
    answer();
    const out = await produceFinalPdf({ report: { ...ready, surveyType }, reportNo: "SH-2026-00007", restricted: false, draw });
    expect(state.reserved).toBe(0);
    expect(draw).toHaveBeenCalledWith(null);
    expect(state.fetches[0].headers).not.toHaveProperty("x-report-number");
    expect(out.reportNo).toBeNull();
  });

  it("draws nothing when no number was given", async () => {
    state.reserve = () => new Response(JSON.stringify({ error: "server_error" }), { status: 500 });
    await expect(produceFinalPdf({ report: ready, restricted: true, draw })).rejects.toThrow();
    expect(draw).not.toHaveBeenCalled();
  });
});
