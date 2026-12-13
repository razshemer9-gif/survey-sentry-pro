import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConsultantSettings } from "./types";

/**
 * An employee no longer writes his settings row — the owner does. The one
 * thing in it that stays his is the library of reference photos, and it must
 * go through the server function that touches that key alone, never through
 * a write of the whole row (which the database now refuses).
 */
const calls = { rpc: [] as [string, unknown][], upsert: [] as unknown[] };
let rpcError: { code: string } | null = null;

vi.mock("./supabase", () => ({
  supabase: {
    rpc: (name: string, args: unknown) => { calls.rpc.push([name, args]); return Promise.resolve({ error: rpcError }); },
    from: () => ({ upsert: (row: unknown) => { calls.upsert.push(row); return Promise.resolve({ error: null }); } }),
  },
}));

const { saveReferencePhotos } = await import("./storage");

const settings = {
  companyName: "חברה", consultantName: "שם", license: "", phone: "", email: "", address: "",
  referencePhotos: [{ id: "p1", label: "דלת", photo: "data:," }],
} as ConsultantSettings;

beforeEach(() => { calls.rpc = []; calls.upsert = []; rpcError = null; });

describe("saving the personal photo library", () => {
  it("sends the photos alone, through the server function", async () => {
    await saveReferencePhotos("me", settings);
    expect(calls.rpc).toEqual([["set_my_reference_photos", { p_photos: settings.referencePhotos }]]);
    expect(calls.upsert).toEqual([]);
  });

  it("a refusal is an error, not a quiet fall back to writing the whole row", async () => {
    rpcError = { code: "42501" };
    await expect(saveReferencePhotos("me", settings)).rejects.toEqual({ code: "42501" });
    expect(calls.upsert).toEqual([]);
  });

  it("a database that does not have the function yet is written as before", async () => {
    rpcError = { code: "PGRST202" };
    await saveReferencePhotos("me", settings);
    expect(calls.upsert).toHaveLength(1);
  });
});
