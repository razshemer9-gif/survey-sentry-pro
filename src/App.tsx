import { lazy, Suspense, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { capturedRecovery } from "@/lib/password-recovery";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { importWithReload } from "@/lib/dynamic-import";
import { projectsEnabled } from "@/lib/projects/enabled";

// Route-level code splitting — each page loads only when visited.
// Behavior and appearance are unchanged; the Suspense fallback is the same
// spinner already shown while auth state is loading. Each import is wrapped
// so a stale chunk reference (from a tab left open across a deploy) retries
// once via a full reload instead of crashing — see dynamic-import.ts.
const Index          = lazy(() => importWithReload(() => import("./pages/Index.tsx")));
const NotFound       = lazy(() => importWithReload(() => import("./pages/NotFound.tsx")));
const ReportEditor   = lazy(() => importWithReload(() => import("./pages/ReportEditor.tsx")));
const Settings       = lazy(() => importWithReload(() => import("./pages/Settings.tsx")));
const MyReports      = lazy(() => importWithReload(() => import("./pages/MyReports.tsx")));
const SettingsType = lazy(() => importWithReload(() => import("./pages/SettingsType.tsx")));
const CompanyReports = lazy(() => importWithReload(() => import("./pages/CompanyReports.tsx")));
const Standards      = lazy(() => importWithReload(() => import("./pages/Standards.tsx")));
const WorkHours      = lazy(() => importWithReload(() => import("./pages/WorkHours.tsx")));
const HoursSummary   = lazy(() => importWithReload(() => import("./pages/HoursSummary.tsx")));
const UserManagement = lazy(() => importWithReload(() => import("./pages/UserManagement.tsx")));
const AuthPage       = lazy(() => importWithReload(() => import("./pages/AuthPage.tsx")));
const SetPassword    = lazy(() => importWithReload(() => import("./pages/SetPasswordPage.tsx")));
// Projects (SHEMER Bridge, stage 4): routed only where projectsEnabled().
const ProjectsList   = lazy(() => importWithReload(() => import("./pages/projects/ProjectsList.tsx")));
const NewProject     = lazy(() => importWithReload(() => import("./pages/projects/NewProject.tsx")));
const ProjectPage    = lazy(() => importWithReload(() => import("./pages/projects/ProjectPage.tsx")));
const EventWizard    = lazy(() => importWithReload(() => import("./pages/projects/EventWizard.tsx")));
const ProjectsChat   = lazy(() => importWithReload(() => import("./pages/projects/chat/Workspace.tsx")));
const ProjectPeople  = lazy(() => importWithReload(() => import("./pages/projects/ProjectPeople.tsx")));
// Every projects screen: shown only to a user the database opens the module to (stage 6.0).
const ProjectsGate   = lazy(() => importWithReload(() => import("./pages/projects/shared.tsx").then((m) => ({ default: m.ProjectsGate }))));

const queryClient = new QueryClient();

function LoadingSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
}

/**
 * Stands in front of the router when the app was opened by a password
 * recovery link.
 *
 * It has to be in front, and not at a route, because the token arrives in the
 * same hash the router reads: `#access_token=...&type=recovery` is not a route
 * and would land on "not found", and by then the library has wiped it anyway.
 * Here the address is never consulted — the answer was taken once, on import,
 * by lib/password-recovery.
 *
 * On the way out the address is set deliberately, because the library left it
 * empty: to the reports list once a password has been chosen, or to the
 * sign-in page when the link was refused.
 */
function RecoveryGate({ children }: { children: React.ReactNode }) {
  const [callback, setCallback] = useState(capturedRecovery);

  if (callback.kind === "none") return <>{children}</>;

  return (
    <Suspense fallback={<LoadingSpinner />}>
      <SetPassword
        callback={callback}
        onDone={(to) => {
          window.location.hash = to === "app" ? "#/" : "#/auth";
          setCallback({ kind: "none" });
        }}
      />
    </Suspense>
  );
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, isAdmin } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!user) return <Navigate to="/auth" replace />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/**
 * Stricter than AdminRoute: the owner only.
 *
 * Other people's surveys are not a management screen. An admin runs users,
 * standards and hours; reading every account's reports is the owner's alone,
 * and the database agrees — the policies on reports and report_summaries
 * name 'owner', so an admin reaching this route would be served an empty
 * list rather than a denial. Turning them away here says why.
 */
function OwnerRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, isOwner } = useAuth();
  if (loading) return <LoadingSpinner />;
  if (!user) return <Navigate to="/auth" replace />;
  if (!isOwner) return <Navigate to="/" replace />;
  return <>{children}</>;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner position="top-center" />
      <RecoveryGate>
        <HashRouter>
          <AuthProvider>
            <Suspense fallback={<LoadingSpinner />}>
              <Routes>
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                <Route path="/report/:id" element={<ProtectedRoute><ReportEditor /></ProtectedRoute>} />
                <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
                <Route path="/my-reports" element={<ProtectedRoute><MyReports /></ProtectedRoute>} />
                <Route path="/hours" element={<ProtectedRoute><WorkHours /></ProtectedRoute>} />
                <Route path="/hours/summary" element={<ProtectedRoute><HoursSummary /></ProtectedRoute>} />
                <Route path="/company-reports" element={<OwnerRoute><CompanyReports /></OwnerRoute>} />
                <Route path="/settings/types" element={<Navigate to="/settings" replace />} />
                {/* Details and stamps are the owner's to enter, his own and each
                    employee's (owner decision 13.12.2026). */}
                <Route path="/settings/types/:type" element={<OwnerRoute><SettingsType /></OwnerRoute>} />
                <Route path="/admin/users/:userId/settings" element={<OwnerRoute><Settings /></OwnerRoute>} />
                <Route path="/admin/users/:userId/settings/types/:type" element={<OwnerRoute><SettingsType /></OwnerRoute>} />
                <Route path="/standards" element={<AdminRoute><Standards /></AdminRoute>} />
                <Route path="/admin/users" element={<AdminRoute><UserManagement /></AdminRoute>} />
                {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
                {projectsEnabled() && (
                  <>
                    <Route path="/projects" element={<ProtectedRoute><ProjectsGate><ProjectsList /></ProjectsGate></ProtectedRoute>} />
                    <Route path="/projects/new" element={<ProtectedRoute><ProjectsGate><NewProject /></ProjectsGate></ProtectedRoute>} />
                    <Route path="/projects/people" element={<ProtectedRoute><ProjectsGate><ProjectPeople /></ProjectsGate></ProtectedRoute>} />
                    <Route path="/projects/chat" element={<ProtectedRoute><ProjectsGate><ProjectsChat /></ProjectsGate></ProtectedRoute>} />
                    <Route path="/projects/chat/:id" element={<ProtectedRoute><ProjectsGate><ProjectsChat /></ProjectsGate></ProtectedRoute>} />
                    <Route path="/projects/:id" element={<ProtectedRoute><ProjectsGate><ProjectPage /></ProjectsGate></ProtectedRoute>} />
                    <Route path="/projects/:id/form" element={<ProtectedRoute><ProjectsGate><EventWizard /></ProjectsGate></ProtectedRoute>} />
                  </>
                )}
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </AuthProvider>
        </HashRouter>
      </RecoveryGate>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
