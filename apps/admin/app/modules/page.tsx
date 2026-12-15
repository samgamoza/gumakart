import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { ModulesView } from "@/components/modules-view";

export default function ModulesPage() {
  return (
    <PatternAdminShell title="GUMA modules">
      <ModulesView />
    </PatternAdminShell>
  );
}
