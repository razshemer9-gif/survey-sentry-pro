import { ReportListScreen } from "@/components/ReportListScreen";

/**
 * Everything the account is allowed to see, whoever wrote it, with the name
 * of the employee on each row.
 *
 * The route is behind OwnerRoute and the rows themselves come from the
 * database under the same policies as everywhere else: an employee reaching
 * this address directly is sent home, and would in any case receive only
 * their own reports.
 */
const CompanyReports = () => (
  <ReportListScreen
    title="דוחות החברה"
    scope="all"
    searchPlaceholder="חיפוש לפי מספר, שם, כתובת או עובד"
    showAuthor
    emptyText="אין עדיין דוחות בחברה."
  />
);

export default CompanyReports;
