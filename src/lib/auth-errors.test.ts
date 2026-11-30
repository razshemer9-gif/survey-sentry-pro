import { describe, expect, it } from "vitest";
import { authErrorMessage } from "./auth-errors";

/** What the client library throws: a message, usually a code, sometimes both. */
function authError(message: string, code?: string) {
  return Object.assign(new Error(message), code ? { code } : {});
}

describe("Hebrew for an auth failure", () => {
  it("prefers the code over the English sentence", () => {
    // Codes are stable across releases; the sentences are not.
    const err = authError("Some wording that changed last Tuesday", "invalid_credentials");
    expect(authErrorMessage(err)).toBe("כתובת דואר אלקטרוני או סיסמה שגויים");
  });

  it("falls back to the sentence when there is no code", () => {
    expect(authErrorMessage(authError("Invalid login credentials")))
      .toBe("כתובת דואר אלקטרוני או סיסמה שגויים");
  });

  it("translates a wrong password", () => {
    expect(authErrorMessage(authError("x", "invalid_credentials"))).toContain("שגויים");
  });

  it("translates a new password that repeats the old one", () => {
    expect(authErrorMessage(authError("x", "same_password"))).toContain("זהה לסיסמה הנוכחית");
    expect(authErrorMessage(authError("New password should be different from the old password")))
      .toContain("זהה לסיסמה הנוכחית");
  });

  it("keeps the server's own length when it states one", () => {
    // The floor is a project setting, so the number is the server's to give.
    expect(authErrorMessage(authError("Password should be at least 6 characters")))
      .toContain("6 תווים לפחות");
  });

  it("hides the seconds from a rate limit, which nobody needs", () => {
    const msg = authErrorMessage(
      authError("For security purposes, you can only request this after 51 seconds"),
    );
    expect(msg).toContain("יותר מדי בקשות");
    expect(msg).not.toContain("51");
  });

  it("translates an email rate limit by code too", () => {
    expect(authErrorMessage(authError("x", "over_email_send_rate_limit")))
      .toContain("יותר מדי בקשות");
  });

  it("tells a consultant whose recovery link died to ask for a new one", () => {
    expect(authErrorMessage(authError("Auth session missing!"))).toContain("קישור שחזור חדש");
    expect(authErrorMessage(authError("x", "session_not_found"))).toContain("קישור שחזור חדש");
  });

  it("names a lost connection as a lost connection", () => {
    expect(authErrorMessage(authError("Failed to fetch"))).toContain("אין חיבור לשרת");
  });

  it("translates a weak password", () => {
    expect(authErrorMessage(authError("x", "weak_password"))).toContain("חלשה מדי");
  });
});

describe("an error it has never met", () => {
  it("passes the words through rather than hiding them", () => {
    // Whoever has to work out what happened is better served by the real
    // words than by "שגיאה".
    const odd = "Postgres said something unrepeatable";
    expect(authErrorMessage(authError(odd))).toBe(odd);
  });

  it("has something to say for an error with no words at all", () => {
    expect(authErrorMessage(authError(""))).toContain("נסה שוב");
    expect(authErrorMessage(null)).toContain("נסה שוב");
    expect(authErrorMessage(undefined)).toContain("נסה שוב");
    expect(authErrorMessage("a bare string")).toContain("נסה שוב");
  });
});
