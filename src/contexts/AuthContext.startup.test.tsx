import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Opening the app.
 *
 * It used to show a spinner over everything until the server had answered
 * twice — who is signed in, then what their role is. The first needs the
 * network whenever the hour-long sign-in token has run out, which is nearly
 * every launch; on a weak connection that was many seconds of nothing. And
 * with no connection at all, the library's "no session" was read as "signed
 * out", and a consultant on site was put on the sign-in screen.
 */

type Reply = { data: { session: { user: { id: string } } | null }; error?: unknown };

let sessionReply: Promise<Reply>;
let roleReply: Promise<{ data: { role?: string } | null; error: unknown }>;
let authEvent: (event: string, session: { user: { id: string } } | null) => void = () => {};
const never = <T,>() => new Promise<T>(() => { /* the server does not answer */ });

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: () => sessionReply,
      onAuthStateChange: (cb: typeof authEvent) => {
        authEvent = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ single: () => roleReply }) }) }),
  },
}));

const { AuthProvider, useAuth } = await import("./AuthContext");
const { SESSION_STORAGE_KEY } = await import("@/lib/stored-session");
const { cacheRole } = await import("@/lib/role-cache");

function Probe() {
  const { user, loading, role, isOwner } = useAuth();
  return <p data-testid="state">{loading ? "loading" : `${user?.id ?? "nobody"}|${role ?? "no role"}|${isOwner ? "owner tools" : "no owner tools"}`}</p>;
}

const state = () => screen.getByTestId("state").textContent;
const signInOnDevice = (id: string) => localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ user: { id } }));
/** What the library does when the server refuses the session, or somebody signs out. */
const libraryForgetsSession = () => localStorage.removeItem(SESSION_STORAGE_KEY);

async function open() {
  await act(async () => { render(<AuthProvider><Probe /></AuthProvider>); });
}

beforeEach(() => {
  localStorage.clear();
  sessionReply = never();
  roleReply = never();
});
afterEach(() => { cleanup(); });

describe("opening the app", () => {
  it("draws at once for somebody the device knows, with the server still silent", async () => {
    signInOnDevice("u-1");
    cacheRole("u-1", "owner");
    await open();
    expect(state()).toBe("u-1|owner|owner tools");
  });

  it("still waits when the device does not know their role, rather than guess", async () => {
    signInOnDevice("u-1");
    await open();
    expect(state()).toBe("loading");
  });

  it("still waits when nobody is known to be signed in", async () => {
    await open();
    expect(state()).toBe("loading");
  });

  it("goes to nobody when the server says nobody is signed in", async () => {
    sessionReply = Promise.resolve({ data: { session: null } });
    await open();
    expect(state()).toBe("nobody|no role|no owner tools");
  });

  it("takes a changed role from the server when it arrives", async () => {
    signInOnDevice("u-1");
    cacheRole("u-1", "owner");
    sessionReply = Promise.resolve({ data: { session: { user: { id: "u-1" } } } });
    roleReply = Promise.resolve({ data: { role: "employee" }, error: null });
    await open();
    expect(state()).toBe("u-1|employee|no owner tools");
  });
});

describe("opening the app with no signal and a sign-in token that has run out", () => {
  // The library cannot renew the token, keeps the stored session, and says
  // "no session" with an error.
  const noSignal: Reply = { data: { session: null }, error: new Error("Failed to fetch") };

  it("stays signed in when the first question comes back empty", async () => {
    signInOnDevice("u-1");
    cacheRole("u-1", "employee");
    sessionReply = Promise.resolve(noSignal);
    await open();
    expect(state()).toBe("u-1|employee|no owner tools");
  });

  it("stays signed in when the library's opening event carries no session", async () => {
    signInOnDevice("u-1");
    cacheRole("u-1", "employee");
    await open();
    await act(async () => { authEvent("INITIAL_SESSION", null); });
    expect(state()).toBe("u-1|employee|no owner tools");
  });
});

describe("really signed out", () => {
  it("is signed out when the server refused the session and the library dropped it", async () => {
    signInOnDevice("u-1");
    cacheRole("u-1", "owner");
    let answer!: (reply: Reply) => void;
    sessionReply = new Promise((resolve) => { answer = resolve; });
    await open();
    expect(state()).toBe("u-1|owner|owner tools");

    libraryForgetsSession();
    await act(async () => { answer({ data: { session: null }, error: new Error("Invalid Refresh Token") }); });
    expect(state()).toBe("nobody|no role|no owner tools");
  });

  it("is signed out on the sign-out event", async () => {
    signInOnDevice("u-1");
    cacheRole("u-1", "owner");
    await open();
    libraryForgetsSession();
    await act(async () => {
      authEvent("SIGNED_OUT", null);
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(state()).toBe("nobody|no role|no owner tools");
  });
});
