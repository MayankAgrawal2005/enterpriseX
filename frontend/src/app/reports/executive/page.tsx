'use client';

import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';

export default function ExecutiveReportsPage() {
  return (
    <AppShell title="Executive Reports">
      <RoleDashboardView />
    </AppShell>
  );
}
