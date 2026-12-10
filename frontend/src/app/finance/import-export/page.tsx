'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';

export default function ImportExportPage() {
  return (
    <AppShell title="Import & Export">
      <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
        <div className="ex-card p-5 space-y-3">
          <h3 className="font-semibold text-sm">Accounting Exports</h3>
          <p className="text-xs text-[#64748B]">Download formula-safe CSV and PDF accounting statements.</p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/v1/reports/trial-balance?format=csv" className="ex-btn-primary px-3 py-1.5 text-xs font-medium">Trial Balance CSV</a>
            <a href="/api/v1/reports/profit-and-loss?format=pdf" target="_blank" rel="noreferrer" className="ex-btn-emerald px-3 py-1.5 text-xs font-medium">Profit & Loss PDF</a>
            <a href="/api/v1/reports/stock-ledger/csv" className="px-3 py-1.5 rounded-lg border border-[#E4E0D6] text-xs font-medium">Stock Ledger CSV</a>
          </div>
        </div>
        <div className="ex-card p-5 space-y-2">
          <h3 className="font-semibold text-sm">Bank Statement Import</h3>
          <p className="text-xs text-[#64748B]">Use Bank Reconciliation to upload and validate bank statement CSVs via Python.</p>
        </div>
      </div>
    </AppShell>
  );
}
