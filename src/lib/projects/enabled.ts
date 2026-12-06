/**
 * Whether this build carries the projects module (SHEMER Bridge).
 *
 * Off unless the build asks for it (VITE_PROJECTS_MODULE=true). With it off, the reports app is exactly what it
 * was: no button, no screen, no request. With it on, the button and the screens still show only to a user the
 * database opens the module to (projects.my_module_access: owner only until the owner opens it to others,
 * stage 6.0, 6.12.2026). The lock itself is in the database (09_rollout_gate.sql), not here.
 */
import { supabaseConfig } from "@/lib/supabase-config";

function flag(): string | undefined {
  try {
    return (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_PROJECTS_MODULE;
  } catch {
    return undefined;
  }
}

export function projectsEnabled(): boolean {
  return flag() === "true" && supabaseConfig.ok;
}
