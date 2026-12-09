/**
 * Which Supabase project this build talks to — and nothing else.
 *
 * There is deliberately no fallback. A build or a dev server with missing or
 * wrong settings must stop with a clear message, never quietly connect to the
 * live company database. A development or test run that points at the live
 * project is refused too, unless VITE_ALLOW_PRODUCTION_DB=true is set on purpose.
 */

/** The live company project. Only production builds may use it without asking. */
export const PRODUCTION_PROJECT_REF = "dkbujtvotivpqyomyhnf";

export interface SupabaseEnv {
  MODE?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_ALLOW_PRODUCTION_DB?: string;
}

export type SupabaseConfig =
  | { ok: true; url: string; key: string; projectRef: string; isProduction: boolean }
  | { ok: false; problem: string };

function clean(value: string | undefined): string {
  const v = (value ?? "").trim();
  // An unfilled template value counts as missing.
  return v === "" || v.startsWith("YOUR-") || v.startsWith("<") ? "" : v;
}

export function resolveSupabaseConfig(env: SupabaseEnv): SupabaseConfig {
  const url = clean(env.VITE_SUPABASE_URL);
  const key = clean(env.VITE_SUPABASE_ANON_KEY);
  const mode = env.MODE ?? "production";

  if (!url) return { ok: false, problem: "חסרה הגדרה VITE_SUPABASE_URL" };
  if (!key) return { ok: false, problem: "חסרה הגדרה VITE_SUPABASE_ANON_KEY" };

  const match = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(url);
  if (!match) return { ok: false, problem: `כתובת Supabase לא תקינה: ${url}` };
  const projectRef = match[1];

  // The app has always used the legacy anon key: the sb_publishable_ format had
  // connectivity problems here. Ask for the right key instead of swapping it.
  if (key.startsWith("sb_")) {
    return { ok: false, problem: "VITE_SUPABASE_ANON_KEY צריך להיות מפתח anon מסוג legacy (JWT), לא sb_" };
  }

  const isProduction = projectRef === PRODUCTION_PROJECT_REF;
  if (isProduction && mode !== "production" && env.VITE_ALLOW_PRODUCTION_DB !== "true") {
    return {
      ok: false,
      problem: `סביבת ${mode} מוגדרת להתחבר למסד הפעיל של החברה. לפיתוח ולבדיקות יש להגדיר את פרויקט הבדיקות.`,
    };
  }

  return { ok: true, url, key, projectRef, isProduction };
}

function readEnv(): SupabaseEnv {
  try {
    return ((import.meta as unknown as { env?: SupabaseEnv }).env ?? {}) as SupabaseEnv;
  } catch {
    return {};
  }
}

/** The problem to show, or null when the settings are usable. */
export function configProblem(c: SupabaseConfig): string | null {
  return "problem" in c ? c.problem : null;
}

export const supabaseConfig: SupabaseConfig = resolveSupabaseConfig(readEnv());
