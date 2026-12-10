'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface SalesInvItem {
  id: string;
  invoiceNumber: string;
  grandTotalPaise: number;
  paidPaise: number;
  outstandingPaise: number;
  status: string;
  customer: { name: string; email: string };
  salesOrder: { orderNumber: string };
}

export default function SalesInvoicesPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.salesInvoices,
    queryFn: () => apiFetch<PaginatedResult<SalesInvItem>>('/finance/sales-invoices'),
  });
  const { data: orders } = useQuery({
    queryKey: QUERY_KEYS.salesOrders,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; orderNumber: string; status: string; customer: { name: string } }>>('/sales/orders?pageSize=50'),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [salesOrderId, setSalesOrderId] = useState('');

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/finance/sales-invoices', {
        method: 'POST',
        body: JSON.stringify({ salesOrderId, postImmediately: true }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Sales Invoice generated and posted.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to generate invoice.');
    }
  }

  async function createPayLink(inv: SalesInvItem) {
    try {
      const res = await apiFetch<{ publicPath: string }>('/finance/payment-links', {
        method: 'POST',
        body: JSON.stringify({
          salesInvoiceId: inv.id,
          amountPaise: inv.outstandingPaise,
          customerEmail: inv.customer.email,
          expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        }),
      });
      toast.success(`Payment Link created: ${res.publicPath}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create payment link.');
    }
  }

  return (
    <AppShell title="Sales Invoices">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Generate customer invoices from dispatched sales orders.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Generate Sales Invoice</button>
        </div>

        {showAdd && (
          <form onSubmit={generate} className="ex-card p-5 flex flex-wrap gap-3 items-center">
            <select value={salesOrderId} onChange={(e) => setSalesOrderId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm min-w-[280px]" required>
              <option value="">Select Dispatched Sales Order</option>
              {(orders?.items ?? []).filter((o) => ['DISPATCHED', 'DELIVERED', 'PARTIALLY_DISPATCHED'].includes(o.status)).map((o) => (
                <option key={o.id} value={o.id}>{o.orderNumber} — {o.customer.name}</option>
              ))}
            </select>
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium">Post Invoice</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Invoice #</th><th className="p-3">Order #</th><th className="p-3">Customer</th><th className="p-3">Total</th><th className="p-3">Paid</th><th className="p-3">Outstanding</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading sales invoices...</td></tr>
              ) : (data?.items ?? []).length === 0 ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No sales invoices available.</td></tr>
              ) : (
                (data?.items ?? []).map((inv) => (
                <tr key={inv.id}>
                  <td className="p-3 font-medium">{inv.invoiceNumber}</td>
                  <td className="p-3">{inv.salesOrder.orderNumber}</td>
                  <td className="p-3">{inv.customer.name}</td>
                  <td className="p-3">{formatINR(inv.grandTotalPaise)}</td>
                  <td className="p-3">{formatINR(inv.paidPaise)}</td>
                  <td className="p-3 font-medium">{formatINR(inv.outstandingPaise)}</td>
                  <td className="p-3"><StatusPill status={inv.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    <a href={`/api/v1/finance/sales-invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">PDF</a>
                    {inv.outstandingPaise > 0 && (
                      <button onClick={() => createPayLink(inv)} className="text-[#287D64] font-semibold hover:underline">Create Payment Link</button>
                    )}
                  </td>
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
