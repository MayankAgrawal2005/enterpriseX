'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

export default function CreditNotesPage() {
  const { data: items = [], isLoading } = useQuery({
    queryKey: ['finance', 'credit-notes'],
    queryFn: () => apiFetch<Array<{ id: string; creditNoteNumber: string; creditNoteType: string; reason: string; totalPaise: number; status: string }>>('/finance/credit-notes'),
  });

  return (
    <AppShell title="Credit Notes">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Credit Note #</th><th className="p-3">Type</th><th className="p-3">Reason</th><th className="p-3">Amount</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {isLoading ? (
              <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">Loading credit notes...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No credit notes available.</td></tr>
            ) : (
              items.map((c) => (
                <tr key={c.id}><td className="p-3 font-medium">{c.creditNoteNumber}</td><td className="p-3">{c.creditNoteType}</td><td className="p-3">{c.reason}</td><td className="p-3">{formatINR(c.totalPaise)}</td><td className="p-3"><StatusPill status={c.status} /></td></tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
