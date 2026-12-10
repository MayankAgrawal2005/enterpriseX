import Link from 'next/link';
import { AppShell } from '@/components/AppShell';

export default function SettingsPage() {
  return (
    <AppShell title="Settings">
      <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
        <Link href="/profile" className="ex-card p-5 hover:shadow-md transition-shadow">
          <h3 className="font-semibold text-[#24465F]">My Profile</h3>
          <p className="text-xs text-[#64748B] mt-1">Manage your name, phone number, and view organization scope.</p>
        </Link>
        <Link href="/settings/security" className="ex-card p-5 hover:shadow-md transition-shadow">
          <h3 className="font-semibold text-[#24465F]">Security & Password</h3>
          <p className="text-xs text-[#64748B] mt-1">Change password and revoke active sessions.</p>
        </Link>
      </div>
    </AppShell>
  );
}
