/**
 * The month's overtime, sent to payroll from the employee's own Outlook
 * (owner request, 13.12.2026).
 *
 * The owner sets two things in the settings: where the month is sent, and
 * which Outlook address belongs to which account. The employee then sends a
 * month with one press. The sending itself is the server's work
 * (supabase/functions/send-overtime) — this file only asks for it and reads
 * back what was sent.
 *
 * Who may write what is decided by the database (overtime.sql), not here.
 */
import { supabase } from "./supabase";
import { isEmail } from "../../supabase/functions/send-overtime/report";

export { isEmail };

export type OvertimeConfig = { recipientEmail: string; recipientName: string };

export type OvertimeSend = {
  id: string;
  userId: string;
  month: string;
  minutes: number;
  fromEmail: string;
  toEmail: string;
  /** Milliseconds, like every other time in the app. */
  sentAt: number;
};

export type SendOutcome =
  | { ok: true; send: OvertimeSend | null }
  | { ok: false; code: string; message: string };

const DEFAULT_RECIPIENT_NAME = "מריס";

type SendRow = {
  id: string; user_id: string; month: string; minutes: number;
  from_email: string; to_email: string; sent_at: string;
};

function toSend(row: SendRow): OvertimeSend {
  return {
    id: row.id,
    userId: row.user_id,
    month: row.month,
    minutes: row.minutes,
    fromEmail: row.from_email,
    toEmail: row.to_email,
    sentAt: Date.parse(row.sent_at),
  };
}

/** Where the month goes, or null while the owner has not said. */
export async function loadOvertimeConfig(): Promise<OvertimeConfig | null> {
  const { data, error } = await supabase
    .from("overtime_config")
    .select("recipient_email, recipient_name")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    recipientEmail: data.recipient_email ?? "",
    recipientName: data.recipient_name || DEFAULT_RECIPIENT_NAME,
  };
}

export async function saveOvertimeConfig(config: OvertimeConfig, byUserId: string): Promise<void> {
  const { error } = await supabase.from("overtime_config").upsert({
    id: true,
    recipient_email: config.recipientEmail.trim().toLowerCase(),
    recipient_name: config.recipientName.trim() || DEFAULT_RECIPIENT_NAME,
    updated_at: new Date().toISOString(),
    updated_by: byUserId,
  });
  if (error) throw error;
}

/** Account → Outlook address. The owner sees every row; anyone else, their own. */
export async function listMailboxes(): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from("employee_mailboxes")
    .select("user_id, outlook_email");
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const row of (data ?? []) as { user_id: string; outlook_email: string }[]) {
    out[row.user_id] = row.outlook_email;
  }
  return out;
}

/** An empty address unlinks the account rather than storing a blank. */
export async function saveMailbox(userId: string, email: string, byUserId: string): Promise<void> {
  const address = email.trim().toLowerCase();
  if (!address) {
    const { error } = await supabase.from("employee_mailboxes").delete().eq("user_id", userId);
    if (error) throw error;
    return;
  }
  const { error } = await supabase.from("employee_mailboxes").upsert({
    user_id: userId,
    outlook_email: address,
    updated_at: new Date().toISOString(),
    updated_by: byUserId,
  });
  if (error) throw error;
}

/** Every send this account may see, newest first. */
export async function listOvertimeSends(): Promise<OvertimeSend[]> {
  const { data, error } = await supabase
    .from("overtime_sends")
    .select("id, user_id, month, minutes, from_email, to_email, sent_at")
    .order("sent_at", { ascending: false })
    .limit(2000);
  if (error) throw error;
  return ((data ?? []) as SendRow[]).map(toSend);
}

/** The latest send of each month for one account. */
export function lastSendByMonth(sends: OvertimeSend[], userId: string): Record<string, OvertimeSend> {
  const out: Record<string, OvertimeSend> = {};
  for (const s of sends) {
    if (s.userId !== userId) continue;
    if (!out[s.month] || out[s.month].sentAt < s.sentAt) out[s.month] = s;
  }
  return out;
}

/** True when the server has what it needs to send; null when it cannot be asked. */
export async function overtimeMailConfigured(): Promise<boolean | null> {
  try {
    const { data, error } = await supabase.functions.invoke("send-overtime", {
      body: { action: "status" },
    });
    if (error) return null;
    return Boolean((data as { configured?: boolean } | null)?.configured);
  } catch {
    return null;
  }
}

/** Ask the server to send one month of the signed-in account's overtime. */
export async function sendOvertimeMonth(month: string): Promise<SendOutcome> {
  try {
    const { data, error } = await supabase.functions.invoke("send-overtime", { body: { month } });
    const body = data as (Partial<SendRow> & {
      ok?: boolean; code?: string; error?: string; recorded?: boolean;
    }) | null;
    if (error || !body) {
      return { ok: false, code: "unreachable", message: "אין חיבור לשרת כרגע. אפשר לנסות שוב כשיש קליטה." };
    }
    if (!body.ok) {
      return { ok: false, code: body.code ?? "error", message: body.error ?? "המייל לא נשלח." };
    }
    return { ok: true, send: body.recorded && body.id ? toSend(body as SendRow) : null };
  } catch {
    return { ok: false, code: "unreachable", message: "אין חיבור לשרת כרגע. אפשר לנסות שוב כשיש קליטה." };
  }
}

/** "13.12.2026, 18:05" — when a month was sent. */
export function formatSentAt(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
