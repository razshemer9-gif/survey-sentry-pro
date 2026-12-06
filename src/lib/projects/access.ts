/**
 * The caller's access to the projects module, asked from the database (projects.my_module_access).
 * Nothing is asked when the build does not carry the module (projectsEnabled() off): the reports app then makes
 * no request at all. The database is the lock; this only decides what to show.
 */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { myAccess } from "./api";
import { projectsEnabled } from "./enabled";

export function useModuleAccess() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["projects", "access", user?.id],
    queryFn: () => myAccess(user!.id),
    enabled: !!user && projectsEnabled(),
    staleTime: 60_000,
    retry: false,
  });
}
