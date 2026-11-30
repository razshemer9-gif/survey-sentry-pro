import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The name the owner records when an account is opened.
 *
 * It exists so that a new consultant is greeted properly on their first
 * launch, having filled in nothing. That only works if reading it back is
 * bounded and never throws: a greeting is the last thing that should keep
 * somebody waiting, and the screen already knows how to say plain "שלום".
 */

let row: { full_name: string | null } | null = null;
let error: { message: string } | null = null;
let hangs = false;
let asked: { column?: string; value?: string } = {};

vi.mock("./supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (column: string, value: string) => {
          asked = { column, value };
          return {
            maybeSingle: async () => {
              if (hangs) await new Promise(() => { /* never answers */ });
              return { data: row, error };
            },
          };
        },
      }),
    }),
  },
}));

const { remoteGetProfileName } = await import("./reports-remote");

beforeEach(() => {
  row = null;
  error = null;
  hangs = false;
  asked = {};
});

describe("reading the name recorded on an account", () => {
  it("gives the name that is there", async () => {
    row = { full_name: "דנה לוי" };
    await expect(remoteGetProfileName("u-1")).resolves.toBe("דנה לוי");
  });

  it("asks for that account and no other", async () => {
    row = { full_name: "דנה לוי" };
    await remoteGetProfileName("u-1");
    expect(asked).toEqual({ column: "user_id", value: "u-1" });
  });

  it("gives nothing where no name was recorded", async () => {
    row = { full_name: null };
    await expect(remoteGetProfileName("u-1")).resolves.toBe("");
  });

  it("gives nothing where there is no row at all", async () => {
    row = null;
    await expect(remoteGetProfileName("u-1")).resolves.toBe("");
  });

  it("trims, so a stray space is not a name", async () => {
    row = { full_name: "  דנה  " };
    await expect(remoteGetProfileName("u-1")).resolves.toBe("דנה");
    row = { full_name: "   " };
    await expect(remoteGetProfileName("u-1")).resolves.toBe("");
  });

  it("throws on a real error, for the caller above to swallow", async () => {
    error = { message: "permission denied" };
    await expect(remoteGetProfileName("u-1")).rejects.toBeTruthy();
  });
});

describe("the greeting's copy of it", () => {
  // storage.ts wraps the read. Imported after the mock, like the rest.
  it("answers within its deadline when the server never does", async () => {
    vi.useFakeTimers();
    const { loadPublishedDisplayName } = await import("./storage");
    hangs = true;

    const asking = loadPublishedDisplayName("u-1");
    let settled = false;
    void asking.then(() => { settled = true; });

    await vi.advanceTimersByTimeAsync(5500);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(asking).resolves.toBe("");
    vi.useRealTimers();
  });

  it("never throws, whatever the server says", async () => {
    const { loadPublishedDisplayName } = await import("./storage");
    error = { message: "permission denied" };
    await expect(loadPublishedDisplayName("u-1")).resolves.toBe("");
  });

  it("hands the name through when there is one", async () => {
    const { loadPublishedDisplayName } = await import("./storage");
    error = null;
    row = { full_name: "דנה לוי" };
    await expect(loadPublishedDisplayName("u-1")).resolves.toBe("דנה לוי");
  });
});
