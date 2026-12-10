import { AppShell } from '@/components/AppShell';
import { RoleDashboardView } from '@/components/RoleDashboardView';
import { OnboardingChecklistCard } from '@/components/OnboardingChecklistCard';

export default function DashboardPage() {
  return (
    <AppShell title="Dashboard">
      <OnboardingChecklistCard />
      <RoleDashboardView />
    </AppShell>
  );
}
