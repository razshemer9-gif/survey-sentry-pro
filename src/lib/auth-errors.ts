/**
 * Hebrew for what Supabase says when a sign-in or a password change fails.
 *
 * The consultants using this app read Hebrew and are standing on a site with
 * one hand on a phone. "AuthApiError: For security purposes, you can only
 * request this after 51 seconds" is not a message to put in front of them.
 *
 * Matched on the error code where there is one, because codes are stable and
 * the English sentences are not. The message is only consulted when no code
 * fits, and anything unrecognised is passed through rather than replaced by a
 * vague catch-all: a message we have not met is still more use to whoever has
 * to work out what happened than "שגיאה".
 */

/** The shape of what the client library throws, as much as matters here. */
export interface AuthLikeError {
  code?: string;
  message?: string;
  status?: number;
}

function readError(err: unknown): AuthLikeError {
  if (!err || typeof err !== "object") return {};
  const e = err as Record<string, unknown>;
  return {
    code: typeof e.code === "string" ? e.code : undefined,
    message: typeof e.message === "string" ? e.message : undefined,
    status: typeof e.status === "number" ? e.status : undefined,
  };
}

const BY_CODE: Record<string, string> = {
  invalid_credentials:    "כתובת דואר אלקטרוני או סיסמה שגויים",
  email_not_confirmed:    "יש לאשר את כתובת הדואר האלקטרוני תחילה",
  user_already_exists:    "כתובת דואר אלקטרוני זו כבר רשומה",
  weak_password:          "הסיסמה חלשה מדי — בחר סיסמה ארוכה יותר",
  same_password:          "הסיסמה החדשה זהה לסיסמה הנוכחית. בחר סיסמה אחרת.",
  over_email_send_rate_limit: "נשלחו יותר מדי בקשות בזמן קצר. המתן דקה ונסה שוב.",
  over_request_rate_limit:    "נשלחו יותר מדי בקשות בזמן קצר. המתן דקה ונסה שוב.",
  session_not_found:      "הקישור אינו תקף יותר. בקש קישור שחזור חדש ונסה שוב.",
  session_expired:        "ההתחברות פגה. התחבר מחדש ונסה שוב.",
  validation_failed:      "אחד הפרטים שהוזנו אינו תקין",
};

/**
 * Phrases, for the cases that arrive without a usable code. Ordered, because
 * the first match wins and some of these overlap — "password" appears in both
 * the length complaint and the weakness complaint.
 */
const BY_PHRASE: [RegExp, string][] = [
  [/invalid login credentials/i,          "כתובת דואר אלקטרוני או סיסמה שגויים"],
  [/email not confirmed/i,                "יש לאשר את כתובת הדואר האלקטרוני תחילה"],
  [/user already registered/i,            "כתובת דואר אלקטרוני זו כבר רשומה"],
  [/password should be at least (\d+)/i,  "הסיסמה צריכה להיות באורך $1 תווים לפחות"],
  [/should be different from the old/i,   "הסיסמה החדשה זהה לסיסמה הנוכחית. בחר סיסמה אחרת."],
  [/password is too weak|weak password/i, "הסיסמה חלשה מדי — בחר סיסמה ארוכה יותר"],
  // "you can only request this after 51 seconds" — the number changes, and a
  // consultant does not need it.
  [/only request this after|rate limit/i, "נשלחו יותר מדי בקשות בזמן קצר. המתן דקה ונסה שוב."],
  [/auth session missing|session.*not found/i,
                                          "הקישור אינו תקף יותר. בקש קישור שחזור חדש ונסה שוב."],
  [/unable to validate email|invalid email/i, "כתובת דואר אלקטרוני לא תקינה"],
  [/failed to fetch|network/i,            "אין חיבור לשרת. בדוק את החיבור לאינטרנט ונסה שוב."],
];

/** Hebrew for an error from the auth service, or the error's own words. */
export function authErrorMessage(err: unknown): string {
  const { code, message } = readError(err);

  if (code && BY_CODE[code]) return BY_CODE[code];

  const text = message ?? "";
  for (const [pattern, hebrew] of BY_PHRASE) {
    const match = pattern.exec(text);
    if (!match) continue;
    // The Hebrew replaces the whole sentence, not just the part that matched
    // — leaving the remainder of the English around it reads worse than
    // either language alone. `$1` lets one entry keep a number the server
    // gave, such as the password length it insists on.
    return hebrew.replace(/\$(\d)/g, (_, i) => match[Number(i)] ?? "");
  }

  return text || "שגיאה בלתי צפויה. נסה שוב.";
}
