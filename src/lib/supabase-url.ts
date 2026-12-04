/**
 * Where this app's Supabase project lives.
 *
 * Its own module so that reading the stored session does not have to import
 * the client — and so a test that mocks the client does not have to know
 * about the session reader at all.
 *
 * There is no fallback address (lib/supabase-config): when the settings are
 * missing this is empty, and main.tsx shows a configuration error instead of
 * starting the app.
 */
import { supabaseConfig } from "./supabase-config";

export const SUPABASE_URL = supabaseConfig.ok ? supabaseConfig.url : "";
