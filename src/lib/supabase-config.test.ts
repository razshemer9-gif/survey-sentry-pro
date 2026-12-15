import { describe, expect, it } from "vitest";
import { PRODUCTION_PROJECT_REF, resolveSupabaseConfig } from "./supabase-config";

const PROD_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const TEST_URL = "https://testprojectref000000.supabase.co";
const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.sig";

describe("resolveSupabaseConfig: no fallback to the live database", () => {
  it("refuses a missing URL instead of using a default project", () => {
    const c = resolveSupabaseConfig({ MODE: "production", VITE_SUPABASE_ANON_KEY: JWT });
    expect(c.ok).toBe(false);
  });

  it("refuses a missing key instead of using a built-in key", () => {
    const c = resolveSupabaseConfig({ MODE: "production", VITE_SUPABASE_URL: PROD_URL });
    expect(c.ok).toBe(false);
  });

  it("treats unfilled template values as missing", () => {
    const c = resolveSupabaseConfig({ MODE: "development", VITE_SUPABASE_URL: "YOUR-URL", VITE_SUPABASE_ANON_KEY: "YOUR-KEY" });
    expect(c.ok).toBe(false);
  });

  it("refuses an sb_ key instead of swapping in another project's key", () => {
    const c = resolveSupabaseConfig({ MODE: "production", VITE_SUPABASE_URL: PROD_URL, VITE_SUPABASE_ANON_KEY: "sb_publishable_x" });
    expect(c.ok).toBe(false);
  });

  it("refuses a malformed URL", () => {
    const c = resolveSupabaseConfig({ MODE: "production", VITE_SUPABASE_URL: "http://example.com", VITE_SUPABASE_ANON_KEY: JWT });
    expect(c.ok).toBe(false);
  });

  it("refuses a development build pointed at the live project", () => {
    const c = resolveSupabaseConfig({ MODE: "development", VITE_SUPABASE_URL: PROD_URL, VITE_SUPABASE_ANON_KEY: JWT });
    expect(c.ok).toBe(false);
  });

  it("refuses a test run pointed at the live project", () => {
    const c = resolveSupabaseConfig({ MODE: "test", VITE_SUPABASE_URL: PROD_URL, VITE_SUPABASE_ANON_KEY: JWT });
    expect(c.ok).toBe(false);
  });

  it("allows development against the live project only when asked on purpose", () => {
    const c = resolveSupabaseConfig({ MODE: "development", VITE_SUPABASE_URL: PROD_URL, VITE_SUPABASE_ANON_KEY: JWT, VITE_ALLOW_PRODUCTION_DB: "true" });
    expect(c.ok && c.isProduction).toBe(true);
  });

  it("allows development against the test project", () => {
    const c = resolveSupabaseConfig({ MODE: "development", VITE_SUPABASE_URL: TEST_URL, VITE_SUPABASE_ANON_KEY: JWT });
    expect(c.ok && !c.isProduction && c.projectRef === "testprojectref000000").toBe(true);
  });

  it("allows the production build against the live project", () => {
    const c = resolveSupabaseConfig({ MODE: "production", VITE_SUPABASE_URL: PROD_URL, VITE_SUPABASE_ANON_KEY: JWT });
    expect(c.ok && c.isProduction).toBe(true);
  });
});
