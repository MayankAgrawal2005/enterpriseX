'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

export default function PurchaseReturnsPage() {
  const { data: items = [] } = useQuery({
    queryKey: ['procurement', 'returns'],
    queryFn: () => apiFetch<Array<{ id: string; returnNumber: string; reason: string; totalPaise: number; status: string; vendor: { name: string }; purchaseOrder: { poNumber: string } }>>('/procurement/purchase-returns'),
  });

  return (
    <AppShell title="Purchase Returns">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Return #</th><th className="p-3">PO #</th><th className="p-3">Vendor</th><th className="p-3">Reason</th><th className="p-3">Amount</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {items.length === 0 ? (
              <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No purchase returns recorded.</td></tr>
            ) : (
              items.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-medium">{r.returnNumber}</td>
                  <td className="p-3">{r.purchaseOrder.poNumber}</td>
                  <td className="p-3">{r.vendor.name}</td>
                  <td className="p-3">{r.reason}</td>
                  <td className="p-3">{formatINR(r.totalPaise)}</td>
                  <td className="p-3"><StatusPill status={r.status} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
