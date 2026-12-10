import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function FinanceDashboardPage() {
  return (
    <AppShell title="Finance Overview">
      <RoleDashboardView forcedScope="FINANCE" />
    </AppShell>
  );
}
