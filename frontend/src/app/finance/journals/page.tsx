'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface JournalItem {
  id: string;
  journalNumber: string;
  journalDate: string;
  referenceType: string;
  description: string;
  totalDebitPaise: number;
  status: string;
}

export default function JournalEntriesPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.journals,
    queryFn: () => apiFetch<PaginatedResult<JournalItem>>('/finance/journals'),
  });

  async function postJournal(id: string) {
    try {
      await apiFetch(`/finance/journals/${id}/post`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.journals });
      toast.success('Journal posted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Post failed.');
    }
  }

  return (
    <AppShell title="Journal Entries">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Journal #</th><th className="p-3">Date</th><th className="p-3">Reference Type</th><th className="p-3">Description</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {(data?.items ?? []).map((j) => (
              <tr key={j.id}>
                <td className="p-3 font-medium">{j.journalNumber}</td>
                <td className="p-3">{new Date(j.journalDate).toLocaleDateString()}</td>
                <td className="p-3">{j.referenceType}</td>
                <td className="p-3">{j.description}</td>
                <td className="p-3 font-medium">{formatINR(j.totalDebitPaise)}</td>
                <td className="p-3"><StatusPill status={j.status} /></td>
                <td className="p-3 text-xs">
                  {j.status === 'APPROVED' && <button onClick={() => postJournal(j.id)} className="text-[#287D64] font-semibold hover:underline">Post Journal</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
