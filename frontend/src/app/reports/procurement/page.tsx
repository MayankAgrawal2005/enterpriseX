'use client';

import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function ProcurementReportsPage() {
  return (
    <AppShell title="Procurement Reports">
      <RoleDashboardView forcedScope="PROCUREMENT" />
    </AppShell>
  );
}
