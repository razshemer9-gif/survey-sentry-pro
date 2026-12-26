import { describe, expect, it } from "vitest";
import { isOutOfSpace } from "./storage-pressure";

describe("isOutOfSpace", () => {
  it("recognises the Postgres codes that mean there is no room", () => {
    expect(isOutOfSpace({ code: "53100", message: "could not extend file" })).toBe(true);
    expect(isOutOfSpace({ code: "53200", message: "out of memory" })).toBe(true);
    expect(isOutOfSpace({ code: "25006", message: "cannot execute INSERT in a read-only transaction" })).toBe(true);
  });

  it("recognises the wording when no code comes with it", () => {
    expect(isOutOfSpace({ message: "cannot execute UPDATE in a read-only transaction" })).toBe(true);
    expect(isOutOfSpace({ message: "The project is in read-only mode" })).toBe(true);
    expect(isOutOfSpace({ message: "No space left on device" })).toBe(true);
  });

  // A false positive would tell the consultant the server is full when it is not.
  it("does not fire on anything else that can fail a save", () => {
    for (const error of [
      { code: "42501", message: "new row violates row-level security policy" },
      { code: "23505", message: "duplicate key value violates unique constraint" },
      { code: "57014", message: "canceling statement due to statement timeout" },
      { message: "Failed to fetch" },
      { message: "TypeError: NetworkError when attempting to fetch resource" },
      { message: "Rate limit exceeded, too many requests" },
      { message: "Request quota exceeded for this API key" },
      { message: "JWT expired" },
      { code: "PGRST116", message: "The result contains 0 rows" },
    ]) {
      expect(isOutOfSpace(error), JSON.stringify(error)).toBe(false);
    }
  });

  it("does not fire on nothing at all", () => {
    expect(isOutOfSpace(null)).toBe(false);
    expect(isOutOfSpace(undefined)).toBe(false);
    expect(isOutOfSpace("read-only transaction")).toBe(false);
    expect(isOutOfSpace({})).toBe(false);
  });
});
