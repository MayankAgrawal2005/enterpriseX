import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function DashboardPage() {
  return (
    <AppShell title="Dashboard">
      <RoleDashboardView />
    </AppShell>
  );
}
