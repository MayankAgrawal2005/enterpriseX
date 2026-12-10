'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface AdminRow {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  accountStatus: string;
  invitationStatus: string;
  lastLoginAt: string | null;
  organization: { id: string; code: string; name: string; lifecycleStatus: string } | null;
}

export default function PlatformAdministratorsPage() {
  const qc = useQueryClient();
  const { data: admins, isLoading } = useQuery({
    queryKey: ['platform-admins'],
    queryFn: () => apiFetch<AdminRow[]>('/platform/administrators'),
  });

  async function resendInvite(orgId: string) {
    try {
      await apiFetch(`/platform/companies/${orgId}/resend-invitation`, { method: 'POST' });
      toast.success('Activation invitation processed.');
      qc.invalidateQueries({ queryKey: ['platform-admins'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to resend invitation.');
    }
  }

  return (
    <AppShell title="Company Administrators">
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">Company Administrators</h2>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Company</th>
                <th className="p-3">Employee Code</th>
                <th className="p-3">Full Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Invitation</th>
                <th className="p-3">Account Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !admins?.length ? (
                <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">No data available</td></tr>
              ) : (
                admins.map((a) => (
                  <tr key={a.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{a.organization?.name} ({a.organization?.code})</td>
                    <td className="p-3">{a.employeeCode}</td>
                    <td className="p-3">{a.fullName}</td>
                    <td className="p-3 text-[#64748B]">{a.email}</td>
                    <td className="p-3">{a.invitationStatus}</td>
                    <td className="p-3">{a.accountStatus}</td>
                    <td className="p-3 text-right">
                      {a.organization && a.invitationStatus !== 'ACCEPTED' && (
                        <button
                          onClick={() => resendInvite(a.organization!.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]"
                        >
                          <Mail className="h-3.5 w-3.5" /> Resend Invitation
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
