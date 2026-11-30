import { ConsultantSettings } from "./types";

/**
 * What to call the person using the app.
 *
 * The rule that matters: never an e-mail address. "שלום razshemer9" is not a
 * greeting, it is a database field leaking onto the screen.
 *
 * There used to be two other ways a name could arrive here, and both are
 * gone. One was a table in this file mapping the start of an address to a
 * name — "ziv" is זיו, "info" is מריס — written when profiles.full_name was
 * empty on every account and there was nowhere else to look. It was a guess,
 * it only ever covered the people who were there when it was written, and it
 * kept real people's names in the source. The other was a box in הגדרות
 * where a consultant typed their own. Both were stopgaps for the same
 * missing thing, and the missing thing now exists: the owner types the name
 * when the account is opened, in ניהול משתמשים.
 *
 * So the name is the one on the profile, and the professional name every
 * report is signed with is the only fallback left — weak on purpose, because
 * an employee signing on behalf of the office would otherwise be greeted by
 * their employer's name.
 */
export function resolveDisplayName(
  settings: Partial<Pick<ConsultantSettings, "consultantName">> | null | undefined,
  profileFullName?: string | null,
): string {
  for (const candidate of [profileFullName, settings?.consultantName]) {
    const trimmed = (candidate ?? "").trim();
    if (trimmed && !looksLikeEmail(trimmed)) return trimmed;
  }
  return "";
}

/** The greeting is warmer with one name than with three. */
export function greetingName(
  settings: Parameters<typeof resolveDisplayName>[0],
  profileFullName?: string | null,
): string {
  const full = resolveDisplayName(settings, profileFullName);
  return full.split(/\s+/)[0] ?? "";
}

/** "שלום זיו", or plain "שלום" when there is no name to use. */
export function greeting(
  settings: Parameters<typeof resolveDisplayName>[0],
  profileFullName?: string | null,
): string {
  const name = greetingName(settings, profileFullName);
  return name ? `שלום ${name}` : "שלום";
}

function looksLikeEmail(value: string): boolean {
  return value.includes("@");
}
