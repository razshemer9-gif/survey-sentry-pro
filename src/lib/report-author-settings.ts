// Whose הגדרות a report is printed with.
//
// A report is signed by the person who wrote it. The screens used to load the
// settings of whoever was looking at it, so the owner producing an employee's
// report printed it with the owner's own name and stamp — and the copy of
// the signer's details a report keeps (see ./report-identity) was refreshed
// only when the author opened it, which left a week of an employee's reports
// untouched after the owner filled in that employee's details (owner,
// 13.12.2026).
//
// The owner can read every account's settings, so for him a report is drawn
// with its author's. The database shows an admin (מנהל) and an employee
// their own settings only — employee details are the owner's alone — so for
// them nothing changes: somebody else's report is drawn as it was.

import { resolveOwnerId } from "./reports-remote";
import { ConsultantSettings, SurveyReport } from "./types";

/**
 * The account whose settings this viewer should draw the report with: the
 * author's when the viewer is the author or the owner, otherwise the
 * viewer's own.
 */
export function settingsAccountFor(
  report: Pick<SurveyReport, "ownerId">,
  viewerId: string,
  role: string | null | undefined,
): string {
  const author = resolveOwnerId(report, viewerId);
  return role === "owner" ? author : viewerId;
}

/**
 * The settings for each of several reports, read once per account.
 * Returns a lookup by report id.
 */
export async function loadSettingsForReports(
  reports: Pick<SurveyReport, "id" | "ownerId">[],
  viewerId: string,
  role: string | null | undefined,
  load: (userId: string) => Promise<ConsultantSettings>,
): Promise<Map<string, { accountId: string; settings: ConsultantSettings }>> {
  const byAccount = new Map<string, Promise<ConsultantSettings>>();
  const out = new Map<string, { accountId: string; settings: ConsultantSettings }>();
  for (const r of reports) {
    const accountId = settingsAccountFor(r, viewerId, role);
    if (!byAccount.has(accountId)) byAccount.set(accountId, load(accountId));
    out.set(r.id, { accountId, settings: await byAccount.get(accountId)! });
  }
  return out;
}
