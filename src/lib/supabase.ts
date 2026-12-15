import { createClient } from "@supabase/supabase-js";
import { configProblem, supabaseConfig } from "./supabase-config";

/**
 * The one Supabase client, built only from this build's own settings
 * (lib/supabase-config): no fallback project and no built-in key, so a build
 * with missing settings can never reach the live database by accident.
 * main.tsx checks the settings first and shows an error screen instead of
 * loading the app, so this throw is a last guard, not the message people see.
 */
if (!supabaseConfig.ok) {
  throw new Error(`Supabase configuration error: ${configProblem(supabaseConfig)}`);
}

export const supabase = createClient(supabaseConfig.url, supabaseConfig.key);
