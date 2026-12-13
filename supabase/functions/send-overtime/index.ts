// Sends an employee's overtime for one month to the payroll contact, from
// the employee's own Outlook address (owner request, 13.12.2026).
//
// How the message leaves in the employee's name without the employee signing
// in to Microsoft: the company's Microsoft 365 has an app registration with
// the application permission Mail.Send, consented to once by the 365
// administrator. With it this function may ask Microsoft Graph to send a
// message as a mailbox of the company. Which mailbox is not up to the caller:
// it is the address the owner typed for that account in the settings
// (public.employee_mailboxes), and the recipient is the one address the owner
// set (public.overtime_config). The caller chooses the month and nothing else.
//
// The message is built here, from the caller's own rows in public.work_hours,
// so what payroll receives is what is on record.
//
// Secrets (Supabase → Edge Functions → Secrets), never in the app:
//   MS_TENANT_ID      the directory (tenant) id of the company's Microsoft 365
//   MS_CLIENT_ID      the application (client) id of the app registration
//   MS_CLIENT_SECRET  a client secret of that app registration
//
// In Microsoft 365 it is worth limiting the app to the employees' mailboxes
// (an application access policy in Exchange Online), so the permission cannot
// reach mailboxes this feature has no business with.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildReport, isEmail, isMonth, reportHtml, reportSubject,
  type ReportEntry,
} from "./report.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Refusals answer 200 with ok:false and a code, so the app reads the reason
// from the body instead of fishing it out of a transport error.
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const refuse = (code: string, error: string, extra: Record<string, unknown> = {}) =>
  json({ ok: false, code, error, ...extra });

function mailSecrets() {
  const tenant = (Deno.env.get("MS_TENANT_ID") ?? "").trim();
  const clientId = (Deno.env.get("MS_CLIENT_ID") ?? "").trim();
  const secret = (Deno.env.get("MS_CLIENT_SECRET") ?? "").trim();
  return tenant && clientId && secret ? { tenant, clientId, secret } : null;
}

/** Microsoft's own short error code, which is safe to show; never the body. */
async function graphCode(res: Response): Promise<string> {
  try {
    const body = await res.json();
    const code = body?.error?.code ?? body?.error;
    return typeof code === "string" ? code.slice(0, 80) : `http_${res.status}`;
  } catch {
    return `http_${res.status}`;
  }
}

async function graphToken(s: { tenant: string; clientId: string; secret: string }): Promise<string> {
  const res = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(s.tenant)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: s.clientId,
        client_secret: s.secret,
        scope: "https://graph.microsoft.com/.default",
      }),
    },
  );
  if (!res.ok) throw new Error(`token:${await graphCode(res)}`);
  const body = await res.json();
  if (typeof body?.access_token !== "string") throw new Error("token:no_token");
  return body.access_token;
}

async function graphSend(token: string, from: string, to: string, toName: string, subject: string, html: string) {
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          subject,
          body: { contentType: "HTML", content: html },
          toRecipients: [{ emailAddress: { address: to, ...(toName ? { name: toName } : {}) } }],
        },
        // So the employee finds it under Sent Items, like any mail they sent.
        saveToSentItems: true,
      }),
    },
  );
  if (!res.ok) throw new Error(`send:${await graphCode(res)}`);
}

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
  const userId = caller.user.id;

  let body: { month?: unknown; action?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "בקשה לא תקינה" }, 400);
  }

  // The settings screen asks only whether the mail connection is set up.
  if (body.action === "status") {
    return json({ ok: true, configured: mailSecrets() !== null });
  }

  if (!isMonth(body.month)) return json({ error: "חודש לא תקין" }, 400);
  const month = body.month;

  // ── From whom, to whom ─────────────────────────────────────────────────
  const [{ data: config }, { data: mailbox }, { data: profile }] = await Promise.all([
    admin.from("overtime_config").select("recipient_email, recipient_name").maybeSingle(),
    admin.from("employee_mailboxes").select("outlook_email").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("full_name").eq("user_id", userId).maybeSingle(),
  ]);

  if (!config || !isEmail(config.recipient_email)) {
    return refuse("no_recipient", "עוד לא הוגדרה בהגדרות הכתובת שאליה נשלחות השעות.");
  }
  if (!mailbox || !isEmail(mailbox.outlook_email)) {
    return refuse("no_mailbox", "עוד לא הוגדרה לך כתובת Outlook. הבעלים מגדיר אותה בהגדרות.");
  }

  // ── What is sent: the caller's own hours, as recorded ──────────────────
  const { data: rows, error: rowsErr } = await admin
    .from("work_hours")
    .select("data")
    .eq("device_id", userId)
    .gte("data->>date", `${month}-01`)
    .lte("data->>date", `${month}-31`);
  if (rowsErr) return json({ error: "שגיאה בקריאת השעות" }, 500);

  const entries = (rows ?? []).map((r) => r.data as ReportEntry);
  const report = buildReport(entries, month, profile?.full_name ?? "");
  if (report.minutes <= 0) {
    return refuse("no_hours", "אין שעות נוספות בחודש הזה.");
  }

  // ── Send ───────────────────────────────────────────────────────────────
  const secrets = mailSecrets();
  if (!secrets) {
    return refuse("not_configured", "החיבור ל-Outlook עוד לא הוגדר בשרת.");
  }

  const from = mailbox.outlook_email.trim().toLowerCase();
  const to = config.recipient_email.trim().toLowerCase();
  try {
    const graph = await graphToken(secrets);
    await graphSend(graph, from, to, (config.recipient_name ?? "").trim(), reportSubject(report), reportHtml(report));
  } catch (err) {
    const detail = err instanceof Error ? err.message : "unknown";
    console.error("[send-overtime] mail was not sent", detail);
    return refuse("send_failed", "המייל לא נשלח. אפשר לנסות שוב בעוד רגע.", { detail });
  }

  // ── Remember that it left ──────────────────────────────────────────────
  const { data: sent, error: sentErr } = await admin
    .from("overtime_sends")
    .insert({
      user_id: userId,
      month,
      minutes: report.minutes,
      from_email: from,
      to_email: to,
      report,
    })
    .select("id, user_id, month, minutes, from_email, to_email, sent_at")
    .single();
  if (sentErr) {
    // The mail has gone; saying otherwise would have it sent twice.
    console.error("[send-overtime] sent, but the record was not written", sentErr.message);
    return json({ ok: true, recorded: false, month, minutes: report.minutes, from_email: from, to_email: to });
  }

  return json({ ok: true, recorded: true, ...sent });
});
