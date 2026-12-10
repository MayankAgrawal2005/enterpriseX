'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function ChartOfAccountsPage() {
  const { data: accounts = [] } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string; accountType: string; normalBalance: string; allowManualPosting: boolean; status: string }>>('/finance/accounts'),
  });

  return (
    <AppShell title="Chart of Accounts">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Code</th><th className="p-3">Account Name</th><th className="p-3">Type</th><th className="p-3">Normal Balance</th><th className="p-3">Manual Posting</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="p-3 font-mono font-medium">{a.code}</td>
                <td className="p-3">{a.name}</td>
                <td className="p-3">{a.accountType}</td>
                <td className="p-3">{a.normalBalance}</td>
                <td className="p-3">{a.allowManualPosting ? 'Allowed' : 'Control Only'}</td>
                <td className="p-3"><StatusPill status={a.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
