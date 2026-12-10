'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface SalesOrderItem {
  id: string;
  orderNumber: string;
  orderDate: string;
  grandTotalPaise: number;
  status: string;
  fulfillmentStatus: string;
  customer: { name: string };
  warehouse: { name: string };
}

export default function SalesOrdersPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.salesOrders,
    queryFn: () => apiFetch<PaginatedResult<SalesOrderItem>>('/sales/orders'),
  });

  async function confirmOrder(id: string) {
    try {
      await apiFetch(`/sales/orders/${id}/confirm`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stock });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.fulfillments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Sales Order confirmed and stock reserved.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Confirmation failed.');
    }
  }

  return (
    <AppShell title="Sales Orders">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage customer orders, approvals, and stock reservations.</p>
          <Link href="/sales/orders/new" className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Create Sales Order
          </Link>
        </div>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Order #</th><th className="p-3">Customer</th><th className="p-3">Warehouse</th><th className="p-3">Total</th><th className="p-3">Status</th><th className="p-3">Fulfillment</th><th className="p-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((o) => (
                <tr key={o.id}>
                  <td className="p-3 font-medium"><Link href={`/sales/orders/${o.id}`} className="text-[#24465F] hover:underline">{o.orderNumber}</Link></td>
                  <td className="p-3">{o.customer.name}</td>
                  <td className="p-3">{o.warehouse.name}</td>
                  <td className="p-3 font-medium">{formatINR(o.grandTotalPaise)}</td>
                  <td className="p-3"><StatusPill status={o.status} /></td>
                  <td className="p-3"><StatusPill status={o.fulfillmentStatus} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {o.status === 'APPROVED' && (
                      <button onClick={() => confirmOrder(o.id)} className="text-[#287D64] font-semibold hover:underline">
                        Confirm Order
                      </button>
                    )}
                    <a href={`/api/v1/sales/orders/${o.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">PDF</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
