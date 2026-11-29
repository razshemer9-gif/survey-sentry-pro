/**
 * Reading a password-recovery link, and judging a new password.
 *
 * Supabase sends the consultant to the app with the recovery token in the
 * address. Two things make that harder here than it sounds.
 *
 * The first is that this app routes on the hash — `#/settings`, `#/report/x`
 * — and the token arrives in that same hash, as `#access_token=...&type=
 * recovery`. The router would read it as a route, find nothing, and show the
 * "not found" page over a perfectly good recovery link. So the address is
 * read once, before the router ever sees it, and what it says is remembered
 * here.
 *
 * The second is that the client library *erases* the hash as soon as it has
 * taken the token out of it (GoTrueClient sets window.location.hash = ''),
 * which is the right thing — a token should not sit in the address bar — but
 * it means the evidence is gone by the time React has mounted. Hence the
 * capture at module scope, which runs while the module graph is still being
 * evaluated. The margin is not a guess: the library clears the hash only
 * after awaiting `_getUser`, a network round trip to Supabase, so every
 * synchronous import in the application has finished long before.
 *
 * None of this grants anything. The token in the address is what lets the
 * password be changed, and the server is the only thing that judges it. This
 * module decides which screen to show.
 */

/** What the address says when the app opens. */
export type RecoveryCallback =
  /** A live recovery link: show the set-a-password screen. */
  | { kind: "recovery" }
  /** The link was refused — expired, already used, or malformed. */
  | { kind: "error"; message: string }
  /** An ordinary visit. */
  | { kind: "none" };

/**
 * Pull the parameters out of an address the way the client library does:
 * from the hash, then from the query string, which wins on a clash.
 *
 * A hash that is a route and not a query string (`#/report/abc`) parses to
 * harmless nonsense — one key, no recognised names — which is exactly what
 * should happen.
 */
function paramsOf(href: string): Record<string, string> {
  const out: Record<string, string> = {};
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return out;
  }
  if (url.hash.startsWith("#")) {
    try {
      new URLSearchParams(url.hash.slice(1)).forEach((v, k) => { out[k] = v; });
    } catch {
      // Not a query string. Nothing to take.
    }
  }
  url.searchParams.forEach((v, k) => { out[k] = v; });
  return out;
}

/**
 * Hebrew for the ways a recovery link can be turned away.
 *
 * `error_code` is the dependable part; the English description that comes
 * with it is only consulted when the code is one we have not met, and is
 * never shown raw — a consultant reading "otp_expired" learns nothing and
 * worries anyway.
 */
function errorMessage(code: string, description: string): string {
  const c = code.toLowerCase();
  const d = description.toLowerCase();

  if (c === "otp_expired" || d.includes("expired")) {
    return "הקישור פג תוקף. קישורי שחזור תקפים לזמן מוגבל — בקש קישור חדש ונסה שוב.";
  }
  if (c === "access_denied" || d.includes("invalid")) {
    return "הקישור אינו תקף. ייתכן שכבר נעשה בו שימוש — בקש קישור חדש ונסה שוב.";
  }
  return "לא ניתן היה לאמת את הקישור. בקש קישור חדש ונסה שוב.";
}

/**
 * What an address means.
 *
 * An error is reported even without `type=recovery`, because a refused link
 * never carries it: Supabase answers an expired link with the error alone.
 * Saying "this link has expired" is the whole point of looking.
 */
export function readRecoveryCallback(href: string): RecoveryCallback {
  const p = paramsOf(href);

  if (p.error || p.error_code || p.error_description) {
    return {
      kind: "error",
      message: errorMessage(p.error_code ?? p.error ?? "", p.error_description ?? ""),
    };
  }
  if (p.type === "recovery" && p.access_token) return { kind: "recovery" };
  return { kind: "none" };
}

/**
 * Read at import time, before the client library can clear the hash.
 *
 * See the note at the top of this file for why this is a module-scope
 * constant and not a function called from somewhere sensible.
 */
const CAPTURED: RecoveryCallback =
  typeof window === "undefined"
    ? { kind: "none" }
    : readRecoveryCallback(window.location.href);

/** What the address said when the app opened. */
export function capturedRecovery(): RecoveryCallback {
  return CAPTURED;
}

// ── Judging a new password ──────────────────────────────────────────────

/**
 * Eight, where the server would accept six.
 *
 * The server's floor is a floor, not a recommendation, and these accounts
 * hold every safety survey the company has written. Being stricter than the
 * server costs a consultant two characters once; it is never the thing that
 * locks someone out, because the rule only ever applies to a password being
 * chosen, never to one already in use.
 */
export const MIN_PASSWORD_LENGTH = 8;

/**
 * What is wrong with a proposed password, in Hebrew, or null when nothing
 * is.
 *
 * Both fields are judged together so that the screen can say one thing at a
 * time, in the order a person fixes them: length first, then the match.
 */
export function passwordProblem(password: string, confirmation: string): string | null {
  if (!password) return "יש להזין סיסמה חדשה.";
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `הסיסמה צריכה להיות באורך ${MIN_PASSWORD_LENGTH} תווים לפחות.`;
  }
  // Leading or trailing spaces survive a copy-paste and are invisible on
  // screen, so a password that "works" today fails tomorrow when it is typed
  // by hand. Refusing is kinder than accepting.
  if (password !== password.trim()) {
    return "הסיסמה אינה יכולה להתחיל או להסתיים ברווח.";
  }
  if (!confirmation) return "יש להזין את הסיסמה פעם שנייה לאימות.";
  if (password !== confirmation) return "שתי הסיסמאות אינן זהות.";
  return null;
}

/**
 * Where the emailed link should land: this app, at its root, with no hash.
 *
 * Built from the running address rather than written down, so it is right in
 * development, right on the deployed site, and right again if the site ever
 * moves. The project's Redirect URLs list has to allow it — that is a setting
 * in Supabase, not something the app can arrange for itself.
 */
export function recoveryRedirectUrl(loc: Pick<Location, "origin" | "pathname"> = window.location): string {
  return `${loc.origin}${loc.pathname}`;
}
