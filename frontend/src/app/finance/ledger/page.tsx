'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

interface LedgerLine {
  id: string;
  description: string | null;
  debitPaise: number;
  creditPaise: number;
  account: { code: string; name: string };
  journalEntry: { journalNumber: string; journalDate: string; referenceType: string; description: string };
}

export default function GeneralLedgerPage() {
  const { data: lines = [] } = useQuery({
    queryKey: QUERY_KEYS.gl,
    queryFn: () => apiFetch<LedgerLine[]>('/finance/ledger'),
  });

  return (
    <AppShell title="General Ledger">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
            <tr><th className="p-3">Date</th><th className="p-3">Journal #</th><th className="p-3">Account</th><th className="p-3">Description</th><th className="p-3">Debit</th><th className="p-3">Credit</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {lines.map((l) => (
              <tr key={l.id}>
                <td className="p-3">{new Date(l.journalEntry.journalDate).toLocaleDateString()}</td>
                <td className="p-3 font-medium">{l.journalEntry.journalNumber}</td>
                <td className="p-3">{l.account.code} — {l.account.name}</td>
                <td className="p-3">{l.description || l.journalEntry.description}</td>
                <td className="p-3 text-[#287D64] font-medium">{l.debitPaise > 0 ? formatINR(l.debitPaise) : '-'}</td>
                <td className="p-3 text-[#24465F] font-medium">{l.creditPaise > 0 ? formatINR(l.creditPaise) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
