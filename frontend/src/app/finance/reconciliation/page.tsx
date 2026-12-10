'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

export default function BankReconciliationPage() {
  const qc = useQueryClient();
  const { data: statements = [] } = useQuery({
    queryKey: ['finance', 'reconciliation'],
    queryFn: () => apiFetch<Array<{ id: string; startDate: string; endDate: string; lines: Array<{ id: string; transactionDate: string; reference: string; description: string; debitPaise: number; creditPaise: number; matchStatus: string }> }>>('/finance/reconciliation'),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/finance/accounts'),
  });
  const [csvContent, setCsvContent] = useState('transaction_date,reference,description,debit,credit,closing_balance\n2026-04-02,VENDOR-PAY-001,ABC Suppliers,23600.00,0,476400.00');
  const [bankAccountId, setBankAccountId] = useState('');

  async function importCsv(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/finance/reconciliation/import', {
        method: 'POST',
        body: JSON.stringify({
          bankAccountId,
          startDate: '2026-04-01',
          endDate: '2026-04-30',
          csvContent,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['finance', 'reconciliation'] });
      toast.success('Bank statement imported.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Import failed.');
    }
  }

  return (
    <AppShell title="Bank Reconciliation">
      <div className="space-y-6">
        <form onSubmit={importCsv} className="ex-card p-5 space-y-3 max-w-3xl">
          <h3 className="text-sm font-semibold">Import Bank Statement CSV</h3>
          <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Bank Account</option>
            {accounts.filter((a) => a.code === '1010').map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
          </select>
          <textarea rows={4} value={csvContent} onChange={(e) => setCsvContent(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-xs font-mono" />
          <button type="submit" className="ex-btn-primary px-4 py-2 text-sm font-medium">Import Statement</button>
        </form>

        {statements.map((s) => (
          <div key={s.id} className="ex-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
                <tr><th className="p-3">Date</th><th className="p-3">Reference</th><th className="p-3">Description</th><th className="p-3">Debit</th><th className="p-3">Credit</th><th className="p-3">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D6]">
                {s.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="p-3">{new Date(l.transactionDate).toLocaleDateString()}</td>
                    <td className="p-3 font-medium">{l.reference}</td>
                    <td className="p-3">{l.description}</td>
                    <td className="p-3">{formatINR(l.debitPaise)}</td>
                    <td className="p-3">{formatINR(l.creditPaise)}</td>
                    <td className="p-3"><StatusPill status={l.matchStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
