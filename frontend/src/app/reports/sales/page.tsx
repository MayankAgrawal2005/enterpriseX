'use client';

import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function SalesReportsPage() {
  return (
    <AppShell title="Sales Reports">
      <RoleDashboardView forcedScope="SALES" />
    </AppShell>
  );
}
