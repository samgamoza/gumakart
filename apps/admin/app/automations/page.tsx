import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { AutomationsView } from "@/components/automations-view";

export default function AutomationsPage() {
  return (
    <PatternAdminShell title="Texts to buyers">
      <AutomationsView />
    </PatternAdminShell>
  );
}
