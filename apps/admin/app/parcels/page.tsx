import { PatternAdminShell } from "@/components/pattern-admin-shell";
import { ParcelsManager } from "@/components/parcels-manager";

export default function ParcelsPage() {
  return (
    <PatternAdminShell title="Parcels & tracking">
      <ParcelsManager />
    </PatternAdminShell>
  );
}
