'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

interface MovementItem {
  id: string;
  movementNumber: string;
  createdAt: string;
  movementType: string;
  referenceNumber: string;
  quantityIn: string;
  quantityOut: string;
  unitCostPaise: string;
  movementValuePaise: number;
  runningBalance: string;
  product: { sku: string; name: string };
  variant: { sku: string; variantName: string } | null;
  warehouse: { name: string };
}

export default function StockLedgerPage() {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.stockLedger,
    queryFn: () => apiFetch<PaginatedResult<MovementItem>>('/inventory/ledger?pageSize=25'),
  });

  return (
    <AppShell title="Stock Ledger">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Append-only immutable stock movement ledger.</p>
          <a href="/api/v1/reports/stock-ledger/csv" className="ex-btn-primary px-4 py-2 text-xs font-medium">
            Export CSV
          </a>
        </div>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Movement #</th>
                <th className="p-3">Date</th>
                <th className="p-3">Product</th>
                <th className="p-3">Warehouse</th>
                <th className="p-3">Type</th>
                <th className="p-3">Reference</th>
                <th className="p-3">In</th>
                <th className="p-3">Out</th>
                <th className="p-3">Unit Cost</th>
                <th className="p-3">Value</th>
                <th className="p-3">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((m) => (
                <tr key={m.id}>
                  <td className="p-3 font-medium">{m.movementNumber}</td>
                  <td className="p-3">{new Date(m.createdAt).toLocaleString()}</td>
                  <td className="p-3">{m.variant?.sku ?? m.product.sku} — {m.product.name}{m.variant ? ` (${m.variant.variantName})` : ''}</td>
                  <td className="p-3">{m.warehouse.name}</td>
                  <td className="p-3">{m.movementType}</td>
                  <td className="p-3">{m.referenceNumber}</td>
                  <td className="p-3 text-[#287D64] font-medium">{Number(m.quantityIn)}</td>
                  <td className="p-3 text-[#991B1B] font-medium">{Number(m.quantityOut)}</td>
                  <td className="p-3">{formatINR(Math.round(Number(m.unitCostPaise)))}</td>
                  <td className="p-3">{formatINR(m.movementValuePaise)}</td>
                  <td className="p-3 font-semibold">{Number(m.runningBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
