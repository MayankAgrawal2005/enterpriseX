'use client';

import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function InventoryReportsPage() {
  return (
    <AppShell title="Inventory Reports">
      <RoleDashboardView forcedScope="INVENTORY" />
    </AppShell>
  );
}
