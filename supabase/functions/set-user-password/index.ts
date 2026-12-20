// Sets a new password on an employee's account, on behalf of the owner
// (owner decision 20.12.2026: employees no longer have a settings screen, so
// the owner keeps their passwords).
//
// Like create-user, this needs the service role key, which must never reach
// the static app. The key stays here, and the function first checks that the
// caller is the owner. The owner's own password is not changed here: he
// changes it on his own הגדרות screen.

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
    .from("profiles").select("role").eq("user_id", caller.user.id).single();
  if (!profile || profile.role !== "owner") {
    return json({ error: "רק הבעלים יכול לאפס סיסמה" }, 403);
  }

  // ── What they asked for ────────────────────────────────────────────────
  let body: { user_id?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "בקשה לא תקינה" }, 400);
  }
  const userId = (body.user_id ?? "").trim();
  const password = body.password ?? "";
  if (!userId) return json({ error: "לא נבחר משתמש" }, 400);
  if (userId === caller.user.id) return json({ error: "את הסיסמה שלך משנים במסך ההגדרות" }, 400);
  if (password.length < 8) return json({ error: "הסיסמה חייבת להיות באורך 8 תווים לפחות" }, 400);

  const { data: target } = await admin
    .from("profiles").select("role").eq("user_id", userId).maybeSingle();
  if (!target) return json({ error: "המשתמש לא נמצא" }, 404);
  if (target.role === "owner") return json({ error: "אי אפשר לאפס סיסמה של בעלים" }, 403);

  // ── Set it ─────────────────────────────────────────────────────────────
  const { error: updErr } = await admin.auth.admin.updateUserById(userId, { password });
  if (updErr) return json({ error: updErr.message }, 400);

  return json({ ok: true });
});
