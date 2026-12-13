import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildReport, isEmail, isMonth, minutesOf, reportHtml, reportSubject, reportText,
} from "../../supabase/functions/send-overtime/report";
import { lastSendByMonth, type OvertimeSend } from "./overtime";
import { jobMinutes, type WorkHoursEntry } from "./work-hours";

const entries: WorkHoursEntry[] = [
  {
    id: "e2", date: "2026-11-24", createdAt: 1, updatedAt: 1, note: "נסיעה נוספת",
    jobs: [{ id: "j3", name: "אירוע בפארק", kind: "hourly", from: "22:00", to: "00:30", place: "חולון" }],
  },
  {
    id: "e1", date: "2026-11-23", createdAt: 1, updatedAt: 1,
    jobs: [
      { id: "j1", name: "פסטיבל אור ראשון", kind: "hourly", from: "17:00", to: "20:30" },
      { id: "j2", name: "סקר נגישות בית ספר", kind: "fixed" },
    ],
  },
  {
    id: "e3", date: "2026-11-25", createdAt: 1, updatedAt: 1, note: "יום בלי שעות",
    jobs: [{ id: "j6", name: "סקר בטיחות", kind: "fixed" }],
  },
  {
    id: "e4", date: "2026-10-30", createdAt: 1, updatedAt: 1,
    jobs: [{ id: "j5", name: "חודש קודם", kind: "hourly", from: "08:00", to: "18:00" }],
  },
];

describe("the month's overtime message", () => {
  const report = buildReport(entries, "2026-11", "זיו");

  it("lists only hourly work of that month, oldest day first", () => {
    expect(report.lines.map((l) => l.name)).toEqual(["פסטיבל אור ראשון", "אירוע בפארק"]);
  });

  it("totals the hours, counting past midnight forward", () => {
    expect(report.minutes).toBe(210 + 150);
  });

  it("counts a job exactly as the app's own screen does", () => {
    for (const e of entries) for (const j of e.jobs) expect(minutesOf(j)).toBe(jobMinutes(j));
  });

  it("carries the notes of days that have hours, and no others", () => {
    expect(report.notes).toEqual([{ date: "2026-11-24", note: "נסיעה נוספת" }]);
  });

  it("names the month and the employee in the subject", () => {
    expect(reportSubject(report)).toBe("שעות נוספות נובמבר 2026 — זיו");
  });

  it("writes the total into both forms of the message", () => {
    expect(reportText(report)).toContain('סה"כ שעות נוספות: 6:00');
    expect(reportHtml(report)).toContain("<b>6:00</b>");
    expect(reportText(report)).not.toContain("סקר נגישות בית ספר");
  });

  it("treats what a person typed as text, never as markup", () => {
    const html = reportHtml(buildReport([
      { date: "2026-11-02", jobs: [{ name: '<img src=x onerror="a()">', kind: "hourly", from: "10:00", to: "11:00" }] },
    ], "2026-11", "<b>שם</b>"));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>שם</b>");
    expect(html).toContain("&lt;img");
  });

  it("is empty for a month with no hourly work", () => {
    expect(buildReport(entries, "2026-09", "זיו").minutes).toBe(0);
  });
});

describe("what the server accepts", () => {
  it("takes a month only as YYYY-MM", () => {
    expect(isMonth("2026-11")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-11-01")).toBe(false);
    expect(isMonth(undefined)).toBe(false);
  });

  it("takes only something shaped like an address", () => {
    expect(isEmail("a@b.co.il")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
    expect(isEmail("a b@c.com")).toBe(false);
  });
});

describe("the latest send of a month", () => {
  const send = (id: string, userId: string, month: string, sentAt: number): OvertimeSend =>
    ({ id, userId, month, minutes: 60, fromEmail: "a@b.co", toEmail: "c@d.co", sentAt });

  it("keeps one per month, the newest, for that account only", () => {
    const by = lastSendByMonth([
      send("1", "u1", "2026-11", 10), send("2", "u1", "2026-11", 30),
      send("3", "u2", "2026-11", 50), send("4", "u1", "2026-10", 5),
    ], "u1");
    expect(by["2026-11"].id).toBe("2");
    expect(by["2026-10"].id).toBe("4");
    expect(Object.keys(by)).toHaveLength(2);
  });
});

/**
 * The rules that matter live in the database and on the server. These read
 * the files themselves, so removing a rule fails a test instead of passing
 * quietly until somebody's mailbox is misused.
 */
describe("who may do what (overtime.sql, send-overtime)", () => {
  const sql = readFileSync("overtime.sql", "utf8");
  const fn = readFileSync("supabase/functions/send-overtime/index.ts", "utf8");

  it("lets only the owner write an employee's Outlook address", () => {
    const writes = [...sql.matchAll(/create policy "([^"]+)" on public\.employee_mailboxes\s+for (\w+)/g)];
    expect(writes.map((m) => `${m[1]}:${m[2]}`)).toEqual([
      "owner manages mailboxes:all", "user reads own mailbox:select",
    ]);
    expect(sql).toMatch(/"owner manages mailboxes"[\s\S]*?get_current_user_role\(\) = 'owner'/);
  });

  it("gives nobody a way to write, change or delete a record of a send", () => {
    const policies = [...sql.matchAll(/on public\.overtime_sends\s+for (\w+)/g)].map((m) => m[1]);
    expect(policies).toEqual(["select", "select"]);
  });

  it("keeps the days of a month that was sent", () => {
    expect(sql).toMatch(/"user deletes own hours"[\s\S]*not public\.overtime_month_sent/);
  });

  it("never drops a table or deletes rows", () => {
    expect(sql).not.toMatch(/drop table|delete from|truncate/i);
  });

  it("takes the sender and the recipient from the database, not from the request", () => {
    expect(fn).toContain('from("employee_mailboxes").select("outlook_email").eq("user_id", userId)');
    expect(fn).toContain('from("overtime_config")');
    expect(fn).toMatch(/let body: \{ month\?: unknown; action\?: unknown \}/);
    expect(fn).toContain('.eq("device_id", userId)');
  });
});
