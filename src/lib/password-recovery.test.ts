import { describe, expect, it } from "vitest";
import {
  MIN_PASSWORD_LENGTH,
  passwordProblem,
  readRecoveryCallback,
  recoveryRedirectUrl,
} from "./password-recovery";

const SITE = "https://razshemer9-gif.github.io/survey-sentry-pro/";

/** The address Supabase actually sends, abbreviated only in the token. */
function recoveryLink(extra = ""): string {
  return (
    `${SITE}#access_token=eyJhbGciOiJIUzI1NiJ9.abc.def` +
    `&expires_at=1800000000&expires_in=3600` +
    `&refresh_token=zzz&token_type=bearer&type=recovery${extra}`
  );
}

describe("reading the address the recovery link lands on", () => {
  it("recognises a live recovery link", () => {
    expect(readRecoveryCallback(recoveryLink())).toEqual({ kind: "recovery" });
  });

  it("is not fooled by a token without the recovery type", () => {
    // A magic-link or OAuth return carries an access_token too, and must not
    // put the consultant in front of a "choose a new password" screen.
    const signIn = `${SITE}#access_token=abc&token_type=bearer&type=magiclink`;
    expect(readRecoveryCallback(signIn)).toEqual({ kind: "none" });
  });

  it("is not fooled by the type alone, with no token to act on", () => {
    expect(readRecoveryCallback(`${SITE}#type=recovery`)).toEqual({ kind: "none" });
  });

  it("leaves the app's own routes alone", () => {
    // This is the whole reason the module exists: these are hashes, and the
    // router owns them.
    for (const route of ["#/", "#/auth", "#/settings", "#/report/abc-123", "#/hours/summary"]) {
      expect(readRecoveryCallback(SITE + route)).toEqual({ kind: "none" });
    }
  });

  it("leaves a plain visit alone", () => {
    expect(readRecoveryCallback(SITE)).toEqual({ kind: "none" });
    expect(readRecoveryCallback(`${SITE}#`)).toEqual({ kind: "none" });
  });

  it("reads a token delivered in the query string", () => {
    // Supabase's own parser lets the query string win over the hash, so a
    // link shaped that way has to be understood the same way.
    const q = `${SITE}?access_token=abc&type=recovery`;
    expect(readRecoveryCallback(q)).toEqual({ kind: "recovery" });
  });

  it("survives an address it cannot parse", () => {
    expect(readRecoveryCallback("not a url")).toEqual({ kind: "none" });
    expect(readRecoveryCallback("")).toEqual({ kind: "none" });
  });
});

describe("a recovery link that was turned away", () => {
  it("says so plainly when the link has expired", () => {
    const expired =
      `${SITE}#error=access_denied&error_code=otp_expired` +
      `&error_description=Email+link+is+invalid+or+has+expired`;
    const result = readRecoveryCallback(expired);

    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.message).toContain("פג תוקף");
    // Never the raw code, which tells a consultant nothing and alarms them.
    expect(result.message).not.toContain("otp_expired");
  });

  it("reports an error even though a refused link carries no recovery type", () => {
    // Supabase answers an expired link with the error and nothing else. If
    // this were missed, the consultant would land on the reports list with no
    // idea why the link did nothing.
    const refused = `${SITE}#error=access_denied&error_code=otp_expired`;
    expect(readRecoveryCallback(refused).kind).toBe("error");
  });

  it("has Hebrew for a code it has never met", () => {
    const odd = `${SITE}#error_code=something_new_entirely`;
    const result = readRecoveryCallback(odd);

    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.message).toContain("בקש קישור חדש");
    expect(result.message).not.toContain("something_new_entirely");
  });

  it("falls back to the English description when there is no code", () => {
    const result = readRecoveryCallback(`${SITE}#error_description=Token+has+expired`);
    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.message).toContain("פג תוקף");
  });
});

describe("judging a new password", () => {
  const good = "s3cret-phrase";

  it("accepts one that is long enough and typed twice the same", () => {
    expect(passwordProblem(good, good)).toBeNull();
  });

  it("refuses one shorter than the minimum", () => {
    const short = "a".repeat(MIN_PASSWORD_LENGTH - 1);
    expect(passwordProblem(short, short)).toContain(String(MIN_PASSWORD_LENGTH));
  });

  it("accepts one exactly at the minimum", () => {
    const edge = "a".repeat(MIN_PASSWORD_LENGTH);
    expect(passwordProblem(edge, edge)).toBeNull();
  });

  it("is stricter than the server, deliberately", () => {
    // Supabase accepts six. These accounts hold every survey the company has
    // written, and the rule only ever applies to a password being chosen.
    expect(MIN_PASSWORD_LENGTH).toBeGreaterThan(6);
  });

  it("refuses a surrounding space, which a copy-paste hides", () => {
    expect(passwordProblem(` ${good}`, ` ${good}`)).toContain("רווח");
    expect(passwordProblem(`${good} `, `${good} `)).toContain("רווח");
  });

  it("allows a space inside, because a passphrase is a good password", () => {
    expect(passwordProblem("two words here", "two words here")).toBeNull();
  });

  it("asks for the second copy before comparing it", () => {
    expect(passwordProblem(good, "")).toContain("פעם שנייה");
  });

  it("says when the two do not match", () => {
    expect(passwordProblem(good, `${good}x`)).toContain("אינן זהות");
  });

  it("complains about length before it complains about the match", () => {
    // One thing at a time, in the order a person fixes them.
    expect(passwordProblem("short", "different")).toContain(String(MIN_PASSWORD_LENGTH));
  });

  it("asks for a password at all", () => {
    expect(passwordProblem("", "")).toContain("יש להזין סיסמה");
  });
});

describe("where the emailed link is told to land", () => {
  it("is the app's own address, without a hash", () => {
    expect(
      recoveryRedirectUrl({
        origin: "https://razshemer9-gif.github.io",
        pathname: "/survey-sentry-pro/",
      }),
    ).toBe("https://razshemer9-gif.github.io/survey-sentry-pro/");
  });

  it("is right in development too", () => {
    expect(recoveryRedirectUrl({ origin: "http://localhost:8080", pathname: "/" }))
      .toBe("http://localhost:8080/");
  });

  it("never carries a hash, which would collide with the token", () => {
    const url = recoveryRedirectUrl({ origin: "https://x.test", pathname: "/app/" });
    expect(url).not.toContain("#");
  });
});
