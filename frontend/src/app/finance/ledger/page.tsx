'use client';

import React, { useMemo, useState } from 'react';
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
  const { data: lines = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.gl,
    queryFn: () => apiFetch<LedgerLine[]>('/finance/ledger'),
  });

  const [accountFilter, setAccountFilter] = useState('');
  const [search, setSearch] = useState('');

  const accounts = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of lines) {
      map.set(l.account.code, `${l.account.code} — ${l.account.name}`);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [lines]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lines.filter((l) => {
      if (accountFilter && l.account.code !== accountFilter) return false;
      if (
        q &&
        !l.journalEntry.journalNumber.toLowerCase().includes(q) &&
        !l.account.name.toLowerCase().includes(q) &&
        !(l.description || l.journalEntry.description).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [lines, accountFilter, search]);

  function exportCsv() {
    const header = 'Date,Journal #,Account Code,Account Name,Description,Debit INR,Credit INR\n';
    const rows = filtered
      .map((l) => {
        const desc = (l.description || l.journalEntry.description || '').replace(/"/g, '""');
        return [
          new Date(l.journalEntry.journalDate).toISOString().slice(0, 10),
          l.journalEntry.journalNumber,
          l.account.code,
          `"${l.account.name.replace(/"/g, '""')}"`,
          `"${desc}"`,
          (l.debitPaise / 100).toFixed(2),
          (l.creditPaise / 100).toFixed(2),
        ].join(',');
      })
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'general-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell title="General Ledger">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div className="flex flex-wrap gap-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search journal #, account, description..."
              className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm min-w-[240px]"
            />
            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
            >
              <option value="">All Accounts</option>
              {accounts.map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </div>
          <button
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="ex-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            Export CSV
          </button>
        </div>

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Journal #</th>
                <th className="p-3">Account</th>
                <th className="p-3">Description</th>
                <th className="p-3">Debit</th>
                <th className="p-3">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading general ledger...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No general ledger entries available.</td></tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id}>
                    <td className="p-3">{new Date(l.journalEntry.journalDate).toLocaleDateString('en-IN')}</td>
                    <td className="p-3 font-medium">{l.journalEntry.journalNumber}</td>
                    <td className="p-3">{l.account.code} — {l.account.name}</td>
                    <td className="p-3">{l.description || l.journalEntry.description}</td>
                    <td className="p-3 text-[#287D64] font-medium">{l.debitPaise > 0 ? formatINR(l.debitPaise) : '-'}</td>
                    <td className="p-3 text-[#24465F] font-medium">{l.creditPaise > 0 ? formatINR(l.creditPaise) : '-'}</td>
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
