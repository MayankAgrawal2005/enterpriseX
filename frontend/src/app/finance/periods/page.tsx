'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

export default function FinancialPeriodsPage() {
  const qc = useQueryClient();
  const { data: periods = [] } = useQuery({
    queryKey: QUERY_KEYS.periods,
    queryFn: () => apiFetch<Array<{ id: string; name: string; fiscalYear: string; startDate: string; endDate: string; status: string }>>('/finance/periods'),
  });

  async function closePeriod(id: string) {
    try {
      await apiFetch(`/finance/periods/${id}/close`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.periods });
      toast.success('Financial period closed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot close period.');
    }
  }

  return (
    <AppShell title="Financial Periods">
      <div className="ex-card overflow-x-auto max-w-4xl">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Period</th><th className="p-3">FY</th><th className="p-3">Start</th><th className="p-3">End</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {periods.map((p) => (
              <tr key={p.id}>
                <td className="p-3 font-medium">{p.name}</td>
                <td className="p-3">{p.fiscalYear}</td>
                <td className="p-3">{new Date(p.startDate).toLocaleDateString()}</td>
                <td className="p-3">{new Date(p.endDate).toLocaleDateString()}</td>
                <td className="p-3"><StatusPill status={p.status} /></td>
                <td className="p-3 text-xs">
                  {p.status === 'OPEN' && <button onClick={() => closePeriod(p.id)} className="text-[#24465F] hover:underline">Close Period</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
