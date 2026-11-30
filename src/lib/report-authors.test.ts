import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Who a screen says did the work.
 *
 * profiles.full_name starts empty on every account, so without a step in
 * between, every list that names people — the company's reports, and now
 * the monthly hours summary the finance office reads — printed raw e-mail
 * addresses. That is the one thing the naming rules exist to prevent.
 */

const rows: { user_id: string; full_name: string | null; email: string | null }[] = [];

vi.mock("./supabase", () => ({
  supabase: {
    from: () => ({
      select: async () => ({ data: rows, error: null }),
    }),
  },
}));

const { remoteListReportAuthors } = await import("./reports-remote");

beforeEach(() => {
  rows.length = 0;
});

describe("naming the person who did the work", () => {
  it("uses the name they saved for themselves", () => {
    rows.push({ user_id: "u1", full_name: "מריס כהן", email: "info@shemer.co.il" });
    return expect(remoteListReportAuthors()).resolves.toEqual({ u1: "מריס כהן" });
  });

  it("treats an empty name as no name", async () => {
    rows.push({ user_id: "u1", full_name: "", email: "info@shemer.co.il" });
    rows.push({ user_id: "u2", full_name: "  ", email: "ziv@shemer.co.il" });
    await expect(remoteListReportAuthors()).resolves
      .toEqual({ u1: "info@shemer.co.il", u2: "ziv@shemer.co.il" });
  });

  it("shows the address only for an account nobody has named", async () => {
    // An unnamed account still has to be told apart from the others, and on
    // an admin screen the address is what does that.
    rows.push({ user_id: "u3", full_name: null, email: "newhire@shemer.co.il" });
    await expect(remoteListReportAuthors()).resolves.toEqual({ u3: "newhire@shemer.co.il" });
  });

  it("leaves out an account with neither a name nor an address", async () => {
    rows.push({ user_id: "u4", full_name: null, email: null });
    await expect(remoteListReportAuthors()).resolves.toEqual({});
  });
});

