import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function ProcurementDashboardPage() {
  return (
    <AppShell title="Procurement Overview">
      <RoleDashboardView forcedScope="PROCUREMENT" />
    </AppShell>
  );
}
