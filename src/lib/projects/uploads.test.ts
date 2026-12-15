/**
 * The automatic upload (owner, 7.12.2026): what goes up, the bytes as they are, a cut that resumes, a final refusal.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectFile } from "./api";
import type { LocalFile } from "./files";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke } } }));
const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./files", () => ({
  localFiles: async () => [...store.values()],
  keepLocal: async (f: { id: string }) => { store.set(f.id, f); },
}));

const sent: { url: string; body: Blob; headers: Record<string, string> }[] = [];
let failNext = 0;
class FakeXhr {
  url = ""; headers: Record<string, string> = {}; status = 0;
  upload: { onprogress?: (e: { loaded: number }) => void } = {};
  onload?: () => void; onerror?: () => void; onabort?: () => void;
  open(_m: string, url: string) { this.url = url; }
  setRequestHeader(k: string, v: string) { this.headers[k] = v; }
  getResponseHeader() { return `"etag-${sent.length}"`; }
  send(body: Blob) {
    setTimeout(() => {
      if (failNext > 0) { failNext--; this.onerror?.(); return; }
      sent.push({ url: this.url, body, headers: this.headers });
      this.upload.onprogress?.({ loaded: body.size });
      this.status = 200; this.onload?.();
    }, 0);
  }
}
vi.stubGlobal("XMLHttpRequest", FakeXhr);

const { startUploads, toSend, useUploads } = await import("./uploads");
void useUploads;

const F = (id: string, size: number, extra: Partial<ProjectFile> = {}): ProjectFile => ({
  id, project_id: "p1", round_no: 0, role: "base", parent_file_id: null, markup_version: null, original_name: `${id}.pdf`,
  mime_type: "application/pdf", size_bytes: size, sha256: "a".repeat(64), transfer_state: "declared", uploaded_by: "u1",
  note: null, created_at: "2026-12-07T10:00:00Z", ...extra,
});
const L = (id: string, bytes: Uint8Array): LocalFile => ({ id, projectId: "p1", name: `${id}.pdf`, mime: "application/pdf", sha256: "a".repeat(64), blob: new Blob([bytes]), savedAt: 1 });
const wait = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => { invoke.mockReset(); store.clear(); sent.length = 0; failNext = 0; localStorage.clear(); });

describe("automatic upload", () => {
  it("sends only the worker's files that are on this phone and not yet up", () => {
    const local = new Map([["a", L("a", new Uint8Array(1))], ["b", L("b", new Uint8Array(1))], ["c", L("c", new Uint8Array(1))]]);
    const files = [F("a", 1), F("b", 1, { transfer_state: "in_transit" }), F("c", 1, { role: "review_pdf" }), F("d", 1), F("e", 1, { transfer_state: "failed" })];
    local.set("e", L("e", new Uint8Array(1)));
    expect(toSend(files, local).map((f) => f.id)).toEqual(["a", "e"]);
  });

  it("puts the bytes as they are, with the signed headers, then completes", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    store.set("s1", L("s1", bytes));
    invoke.mockImplementation(async (_n: string, { body }: { body: { action: string } }) => (
      body.action === "put" ? { data: { mode: "single", url: "https://r2/x", headers: { "content-type": "application/pdf", "x-amz-checksum-sha256": "abc" } } } : { data: { result: "uploaded" } }));
    const done = vi.fn();
    startUploads([F("s1", 4)], new Map([["s1", store.get("s1") as LocalFile]]), done);
    await wait();
    expect(sent).toHaveLength(1);
    expect(sent[0].headers["x-amz-checksum-sha256"]).toBe("abc");
    expect(sent[0].body).toBe((store.get("s1") as LocalFile).blob);   // the phone's own copy, not a re-encoded one
    expect(bytes.length).toBe(4);
    expect(invoke.mock.calls.map((c) => c[1].body.action)).toEqual(["put", "complete"]);
    expect(done).toHaveBeenCalled();
  });

  it("a cut multipart upload asks again with its upload id and sends only the missing parts", async () => {
    const bytes = new Uint8Array(20);
    store.set("m1", L("m1", bytes));
    let round = 0;
    invoke.mockImplementation(async (_n: string, { body }: { body: { action: string; upload_id?: string } }) => {
      if (body.action !== "put") return { data: { result: "uploaded" } };
      round++;
      return { data: round === 1
        ? { mode: "multipart", upload_id: "U1", part_size: 8, total: 3, done: [], links: [{ n: 1, url: "p1" }, { n: 2, url: "p2" }, { n: 3, url: "p3" }] }
        : { mode: "multipart", upload_id: "U1", part_size: 8, total: 3, done: [{ n: 1, etag: "e1" }], links: [{ n: 2, url: "p2" }, { n: 3, url: "p3" }] } };
    });
    // part 2 is cut the first time
    let calls = 0;
    const orig = FakeXhr.prototype.send;
    FakeXhr.prototype.send = function (b: Blob) { calls++; if (calls === 2) { setTimeout(() => this.onerror?.(), 0); return; } orig.call(this, b); };
    const local = new Map([["m1", store.get("m1") as LocalFile]]);
    startUploads([F("m1", 20)], local, () => {});
    await wait();
    expect(localStorage.getItem("shemer-upload-m1")).toContain("U1");
    startUploads([F("m1", 20)], local, () => {});   // back in front: goes on
    await wait();
    FakeXhr.prototype.send = orig;
    const second = invoke.mock.calls.filter((c) => c[1].body.action === "put")[1][1].body;
    expect(second.upload_id).toBe("U1");
    expect(sent.map((s) => s.url)).toEqual(["p1", "p2", "p3"]);
    const complete = invoke.mock.calls.find((c) => c[1].body.action === "complete")[1].body;
    expect(complete.parts.map((p: { n: number }) => p.n)).toEqual([1, 2, 3]);
    expect(localStorage.getItem("shemer-upload-m1")).toBeNull();
  });

  it("a refusal that another try will not fix stops, and is not retried by itself", async () => {
    store.set("big", L("big", new Uint8Array(1)));
    invoke.mockResolvedValue({ data: null, error: { message: "x", context: { json: async () => ({ error: "file too large for cloud transfer" }) } } });
    const local = new Map([["big", store.get("big") as LocalFile]]);
    startUploads([F("big", 1)], local, () => {});
    await wait();
    startUploads([F("big", 1)], local, () => {});
    await wait();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
