import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function InventoryDashboardPage() {
  return (
    <AppShell title="Inventory Overview">
      <RoleDashboardView forcedScope="INVENTORY" />
    </AppShell>
  );
}
