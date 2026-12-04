/**
 * Whether this build shows the projects module (SHEMER Bridge, stage 4).
 *
 * Off unless the build asks for it (VITE_PROJECTS_MODULE=true), and never
 * against the live company database: until the owner approves going live,
 * the module exists only in the test environment. With it off, the reports
 * app is exactly what it was — no button, no screen, no request.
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
  return flag() === "true" && supabaseConfig.ok && !supabaseConfig.isProduction;
}
