'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface StatementRow {
  id: string;
  startDate: string;
  endDate: string;
  lines: Array<{
    id: string;
    transactionDate: string;
    reference: string;
    description: string;
    debitPaise: number;
    creditPaise: number;
    matchStatus: string;
  }>;
}

const SAMPLE_TEMPLATE =
  'transaction_date,reference,description,debit,credit,closing_balance\n2026-04-02,SS-VENDOR-PAY-001,Sample Vendor Payment,42000.00,0,158000.00';

export default function BankReconciliationPage() {
  const qc = useQueryClient();
  const { data: statements = [], isLoading } = useQuery({
    queryKey: ['finance', 'reconciliation'],
    queryFn: () => apiFetch<StatementRow[]>('/finance/reconciliation'),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/finance/accounts'),
  });
  const [csvContent, setCsvContent] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [startDate, setStartDate] = useState('2026-04-01');
  const [endDate, setEndDate] = useState('2026-04-30');
  const [importing, setImporting] = useState(false);

  const previewRows = csvContent
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .filter(Boolean)
    .map((line) => line.split(',').map((c) => c.trim()));

  function downloadTemplate() {
    const blob = new Blob([SAMPLE_TEMPLATE], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'enterprisex-bank-statement-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileUpload(file: File) {
    const text = await file.text();
    setCsvContent(text);
    toast.success(`Loaded ${file.name} for preview.`);
  }

  async function importCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!csvContent.trim()) {
      toast.error('Please upload a CSV file or paste statement rows.');
      return;
    }
    setImporting(true);
    try {
      await apiFetch('/finance/reconciliation/import', {
        method: 'POST',
        body: JSON.stringify({
          bankAccountId,
          startDate,
          endDate,
          csvContent,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['finance', 'reconciliation'] });
      toast.success('Bank statement imported and matched.');
      setCsvContent('');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <AppShell title="Bank Reconciliation">
      <div className="space-y-6">
        <form onSubmit={importCsv} className="ex-card p-5 space-y-4 max-w-4xl text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#24465F]">Import Bank Statement CSV</h3>
            <button type="button" onClick={downloadTemplate} className="px-3 py-1.5 rounded-lg border border-[#E4E0D6] bg-white hover:bg-[#EFEADF] inline-flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" /> Download Sample CSV Template
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white" required>
              <option value="">Select Bank Account *</option>
              {accounts.filter((a) => a.code === '1010' || a.code === '1000').map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
          </div>

          <div className="p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6] flex flex-wrap items-center gap-3">
            <Upload className="h-4 w-4 text-[#24465F]" />
            <span className="font-medium">Upload CSV File:</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileUpload(f);
              }}
            />
          </div>

          <textarea
            rows={4}
            placeholder="transaction_date,reference,description,debit,credit,closing_balance"
            value={csvContent}
            onChange={(e) => setCsvContent(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] font-mono"
          />

          {previewRows.length > 0 && (
            <div className="border border-[#E4E0D6] rounded-lg overflow-x-auto">
              <div className="px-3 py-1.5 bg-[#EFEADF] font-semibold">Preview ({previewRows.length} rows)</div>
              <table className="w-full text-xs">
                <tbody>
                  {previewRows.slice(0, 5).map((cols, i) => (
                    <tr key={i} className="border-t border-[#E4E0D6]">
                      {cols.map((c, j) => <td key={j} className="p-2">{c}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <button type="submit" disabled={importing} className="ex-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
            {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {importing ? 'Importing Statement...' : 'Import Statement'}
          </button>
        </form>

        {isLoading ? (
          <div className="ex-card p-6 text-center text-xs text-[#64748B]">Loading reconciliation statements...</div>
        ) : statements.length === 0 ? (
          <div className="ex-card p-6 text-center text-xs text-[#64748B]">No bank statements imported yet.</div>
        ) : (
          statements.map((s) => {
            const matchedCount = s.lines.filter((l) => l.matchStatus === 'MATCHED').length;
            const unmatchedCount = s.lines.length - matchedCount;
            return (
              <div key={s.id} className="ex-card overflow-x-auto">
                <div className="p-3 bg-[#F7F4EB] border-b border-[#E4E0D6] flex flex-wrap justify-between text-xs">
                  <span>Statement: <strong>{new Date(s.startDate).toLocaleDateString()} – {new Date(s.endDate).toLocaleDateString()}</strong></span>
                  <span>Matched: <strong className="text-[#287D64]">{matchedCount}</strong> • Unmatched: <strong className="text-[#92400E]">{unmatchedCount}</strong></span>
                </div>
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
            );
          })
        )}
      </div>
    </AppShell>
  );
}
