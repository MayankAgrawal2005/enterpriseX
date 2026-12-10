'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface SoDetail {
  id: string;
  orderNumber: string;
  status: string;
  grandTotalPaise: number;
  customer: { name: string };
  warehouse: { name: string };
  lines: Array<{ id: string; skuSnapshot: string; orderedQuantity: string; unitPricePaise: number; lineTotalPaise: number }>;
}

export default function SalesOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { data: so } = useQuery({
    queryKey: ['sales-order', id],
    queryFn: () => apiFetch<SoDetail>(`/sales/orders/${id}`),
  });

  async function confirm() {
    try {
      await apiFetch(`/sales/orders/${id}/confirm`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['sales-order', id] });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders });
      toast.success('Order confirmed and stock reserved.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Confirmation failed.');
    }
  }

  return (
    <AppShell title={so ? `Sales Order ${so.orderNumber}` : 'Sales Order'}>
      {so && (
        <div className="space-y-4">
          <div className="ex-card p-5 flex justify-between items-center">
            <div>
              <div className="text-lg font-bold">{so.orderNumber}</div>
              <div className="text-xs text-[#64748B]">{so.customer.name} | {so.warehouse.name}</div>
            </div>
            <div className="flex items-center gap-3">
              <StatusPill status={so.status} />
              {so.status === 'APPROVED' && <button onClick={confirm} className="ex-btn-emerald px-4 py-2 text-xs font-semibold">Confirm Order</button>}
              <a href={`/api/v1/sales/orders/${so.id}/pdf`} target="_blank" rel="noreferrer" className="ex-btn-primary px-4 py-2 text-xs font-semibold">Download PDF</a>
            </div>
          </div>
          <div className="ex-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
                <tr><th className="p-3">SKU</th><th className="p-3">Ordered</th><th className="p-3">Unit Price</th><th className="p-3">Line Total</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D6]">
                {so.lines.map((l) => (
                  <tr key={l.id}><td className="p-3 font-medium">{l.skuSnapshot}</td><td className="p-3">{Number(l.orderedQuantity)}</td><td className="p-3">{formatINR(l.unitPricePaise)}</td><td className="p-3 font-medium">{formatINR(l.lineTotalPaise)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
