import { useNavigate } from "react-router-dom";
import { AppShell } from "@/components/AppShell";
import { PageHeader } from "@/components/ds";
import { ReportArchive } from "@/components/archive/ReportArchive";

/** ארכיון דוחות - the owner's alone (OwnerRoute in App.tsx, and the database). */
export default function ReportArchivePage() {
  const navigate = useNavigate();
  return (
    <AppShell>
      <PageHeader title="ארכיון דוחות" onBack={() => navigate("/settings")} backLabel="חזרה להגדרות" />
      <div className="px-4 pb-10 pt-4">
        <ReportArchive />
      </div>
    </AppShell>
  );
}
