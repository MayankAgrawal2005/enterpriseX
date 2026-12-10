'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

interface TrialBalanceData {
  rows: Array<{ code: string; name: string; accountType: string; periodDebitPaise: number; periodCreditPaise: number; closingDebitPaise: number; closingCreditPaise: number }>;
  totals: { totalPeriodDebitPaise: number; totalPeriodCreditPaise: number; totalClosingDebitPaise: number; totalClosingCreditPaise: number; isBalanced: boolean };
}

interface PnlData {
  salesRevenuePaise: number;
  salesReturnsPaise: number;
  netRevenuePaise: number;
  cogsPaise: number;
  grossProfitPaise: number;
  operatingExpensesPaise: number;
  netProfitPaise: number;
}

interface BalanceSheetData {
  totalAssetsPaise: number;
  totalLiabilitiesPaise: number;
  totalEquityPaise: number;
  totalLiabilitiesAndEquityPaise: number;
  isBalanced: boolean;
}

export default function FinancialReportsPage() {
  const { data: tb } = useQuery({
    queryKey: ['reports', 'trial-balance'],
    queryFn: () => apiFetch<TrialBalanceData>('/reports/trial-balance'),
  });
  const { data: pnl } = useQuery({
    queryKey: ['reports', 'pnl'],
    queryFn: () => apiFetch<PnlData>('/reports/profit-and-loss'),
  });
  const { data: bs } = useQuery({
    queryKey: ['reports', 'balance-sheet'],
    queryFn: () => apiFetch<BalanceSheetData>('/reports/balance-sheet'),
  });

  return (
    <AppShell title="Financial Reports">
      <div className="space-y-6">
        <div className="flex flex-wrap gap-3">
          <a href="/api/v1/reports/trial-balance?format=csv" className="ex-btn-primary px-4 py-2 text-xs font-medium">Download Trial Balance CSV</a>
          <a href="/api/v1/reports/profit-and-loss?format=pdf" target="_blank" rel="noreferrer" className="ex-btn-emerald px-4 py-2 text-xs font-medium">Download Profit & Loss PDF</a>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="ex-card p-5 space-y-3">
            <h3 className="text-sm font-semibold">Profit & Loss Statement</h3>
            {pnl && (
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between"><span>Sales Revenue</span><span>{formatINR(pnl.salesRevenuePaise)}</span></div>
                <div className="flex justify-between"><span>Cost of Goods Sold</span><span>{formatINR(pnl.cogsPaise)}</span></div>
                <div className="flex justify-between font-semibold border-t border-[#E4E0D6] pt-1.5"><span>Gross Profit</span><span className="text-[#287D64]">{formatINR(pnl.grossProfitPaise)}</span></div>
                <div className="flex justify-between"><span>Operating Expenses</span><span>{formatINR(pnl.operatingExpensesPaise)}</span></div>
                <div className="flex justify-between font-bold text-base border-t border-[#E4E0D6] pt-1.5"><span>Net Profit</span><span>{formatINR(pnl.netProfitPaise)}</span></div>
              </div>
            )}
          </div>

          <div className="ex-card p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold">Balance Sheet Summary</h3>
              {bs && <StatusPill status={bs.isBalanced ? 'MATCHED' : 'FAILED'} />}
            </div>
            {bs && (
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between font-semibold"><span>Total Assets</span><span>{formatINR(bs.totalAssetsPaise)}</span></div>
                <div className="flex justify-between"><span>Total Liabilities</span><span>{formatINR(bs.totalLiabilitiesPaise)}</span></div>
                <div className="flex justify-between"><span>Total Equity (incl. Earnings)</span><span>{formatINR(bs.totalEquityPaise)}</span></div>
                <div className="flex justify-between font-bold text-base border-t border-[#E4E0D6] pt-1.5"><span>Liabilities + Equity</span><span>{formatINR(bs.totalLiabilitiesAndEquityPaise)}</span></div>
              </div>
            )}
          </div>
        </div>

        <div className="ex-card overflow-x-auto">
          <div className="p-4 border-b border-[#E4E0D6] flex justify-between items-center">
            <h3 className="text-sm font-semibold">Trial Balance</h3>
            {tb && <StatusPill status={tb.totals.isBalanced ? 'MATCHED' : 'FAILED'} />}
          </div>
          <table className="w-full text-xs">
            <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
              <tr><th className="p-2.5">Code</th><th className="p-2.5">Account Name</th><th className="p-2.5">Type</th><th className="p-2.5 text-right">Period Debit</th><th className="p-2.5 text-right">Period Credit</th><th className="p-2.5 text-right">Closing Debit</th><th className="p-2.5 text-right">Closing Credit</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(tb?.rows ?? []).map((r) => (
                <tr key={r.code}>
                  <td className="p-2.5 font-mono">{r.code}</td>
                  <td className="p-2.5">{r.name}</td>
                  <td className="p-2.5">{r.accountType}</td>
                  <td className="p-2.5 text-right">{formatINR(r.periodDebitPaise)}</td>
                  <td className="p-2.5 text-right">{formatINR(r.periodCreditPaise)}</td>
                  <td className="p-2.5 text-right font-medium">{formatINR(r.closingDebitPaise)}</td>
                  <td className="p-2.5 text-right font-medium">{formatINR(r.closingCreditPaise)}</td>
                </tr>
              ))}
              {tb && (
                <tr className="bg-[#EFEADF] font-bold">
                  <td colSpan={3} className="p-2.5">Totals</td>
                  <td className="p-2.5 text-right">{formatINR(tb.totals.totalPeriodDebitPaise)}</td>
                  <td className="p-2.5 text-right">{formatINR(tb.totals.totalPeriodCreditPaise)}</td>
                  <td className="p-2.5 text-right">{formatINR(tb.totals.totalClosingDebitPaise)}</td>
                  <td className="p-2.5 text-right">{formatINR(tb.totals.totalClosingCreditPaise)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
