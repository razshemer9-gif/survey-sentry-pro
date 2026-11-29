import { User } from "@supabase/supabase-js";
import { clearCachedRole } from "./role-cache";
import { withDeadline, withTimeout } from "./async";
import { recoveryRedirectUrl } from "./password-recovery";
import { storedSessionUser } from "./stored-session";
import { supabase } from "./supabase";

export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

/**
 * How long a password operation may wait before it is called a failure.
 *
 * `withDeadline` and not `withTimeout`: there is no sensible stand-in answer
 * for "did the email go out" or "was the password changed". Failing says so;
 * a fallback would quietly lie.
 */
const PASSWORD_DEADLINE_MS = 15_000;

/**
 * Ask Supabase to email a recovery link.
 *
 * Deliberately says nothing about whether the address is registered — the
 * server answers the same either way, and so does the screen. Anyone can
 * reach the sign-in page, and "that address has no account here" tells them
 * who works at the company.
 */
export async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await withDeadline(
    supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: recoveryRedirectUrl(),
    }),
    PASSWORD_DEADLINE_MS,
    "שליחת הקישור לקחה יותר מדי זמן — בדוק חיבור לאינטרנט ונסה שוב",
  );
  if (error) throw error;
}

/**
 * Set the password of whoever the current session belongs to.
 *
 * Used from the recovery screen, where the session came from the emailed
 * link, and from הגדרות, where it came from signing in. The server decides
 * in both cases; this does not check who is asking, because the session
 * already answers that and nothing here could add to it.
 */
export async function setNewPassword(password: string): Promise<void> {
  const { error } = await withDeadline(
    supabase.auth.updateUser({ password }),
    PASSWORD_DEADLINE_MS,
    "עדכון הסיסמה לקח יותר מדי זמן — בדוק חיבור לאינטרנט ונסה שוב",
  );
  if (error) throw error;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  // Here, and not wherever the app merely fails to find out who is signed
  // in: this is the one moment a person said to forget them.
  clearCachedRole();
}

export function onAuthChange(cb: (user: User | null) => void): () => void {
  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    cb(session?.user ?? null);
  });
  return () => subscription.unsubscribe();
}

/**
 * Bounded, and from the device when the server will not say.
 *
 * getUser always goes to the network, so an unreachable server did not
 * mean "I could not check" — it meant waiting with no end.
 */
export async function getCurrentUser(): Promise<User | null> {
  return withTimeout(
    supabase.auth.getUser().then((r) => r.data.user),
    5000,
    storedSessionUser(),
  );
}
