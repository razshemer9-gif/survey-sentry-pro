// Opens an account on behalf of the owner (owner decision 05.12.2026: only
// the owner opens accounts; until then an admin could too).
//
// The key that can create users is the service role key, which must never
// reach the app: the app is a static site, so anything in it is readable by
// anyone who opens the page. The key stays here, on the server, and the only
// way to reach it is through this function — which first checks who is
// asking and refuses anyone who is not the owner.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ── Who is asking ──────────────────────────────────────────────────────
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "לא מחובר" }, 401);

  const { data: caller, error: callerErr } = await admin.auth.getUser(token);
  if (callerErr || !caller?.user) return json({ error: "לא מחובר" }, 401);

  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("user_id", caller.user.id)
    .single();

  if (!profile || profile.role !== "owner") {
    return json({ error: "רק הבעלים יכול לפתוח חשבון" }, 403);
  }

  // ── What they asked for ────────────────────────────────────────────────
  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "בקשה לא תקינה" }, 400);
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const password = body.password ?? "";

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return json({ error: "כתובת דוא\"ל לא תקינה" }, 400);
  }
  if (password.length < 8) {
    return json({ error: "הסיסמה חייבת להיות באורך 8 תווים לפחות" }, 400);
  }

  // ── Open the account ───────────────────────────────────────────────────
  // email_confirm: the owner vouched for this address, so the new user signs
  // in straight away rather than waiting for a confirmation mail.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createErr) {
    const already = /already|exists|registered/i.test(createErr.message);
    return json(
      { error: already ? "כבר קיים חשבון עם הדוא\"ל הזה" : createErr.message },
      already ? 409 : 400,
    );
  }

  return json({ ok: true, user_id: created.user?.id, email });
});
