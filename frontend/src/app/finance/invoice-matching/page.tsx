'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

export default function InvoiceMatchingPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.vendorInvoices,
    queryFn: () =>
      apiFetch<PaginatedResult<{ id: string; invoiceNumber: string; vendorInvoiceNumber: string; matchingStatus: string; status: string; vendor: { name: string }; purchaseOrder: { poNumber: string } }>>('/finance/vendor-invoices'),
  });

  async function runMatch(id: string) {
    try {
      const res = await apiFetch<{ matchingStatus: string }>(`/finance/vendor-invoices/${id}/match`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendorInvoices });
      toast.success(`Match status: ${res.matchingStatus}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Matching failed.');
    }
  }

  return (
    <AppShell title="Three-Way Matching">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Invoice #</th><th className="p-3">Vendor</th><th className="p-3">PO #</th><th className="p-3">Match Status</th><th className="p-3">Invoice Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {isLoading ? (
              <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading invoices for matching...</td></tr>
            ) : (data?.items ?? []).length === 0 ? (
              <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No vendor invoices available for matching.</td></tr>
            ) : (
              (data?.items ?? []).map((inv) => (
              <tr key={inv.id}>
                <td className="p-3 font-medium">{inv.invoiceNumber} ({inv.vendorInvoiceNumber})</td>
                <td className="p-3">{inv.vendor.name}</td>
                <td className="p-3">{inv.purchaseOrder.poNumber}</td>
                <td className="p-3"><StatusPill status={inv.matchingStatus} /></td>
                <td className="p-3"><StatusPill status={inv.status} /></td>
                <td className="p-3 text-xs">
                  <button onClick={() => runMatch(inv.id)} className="text-[#24465F] font-semibold hover:underline">Run Matching</button>
                </td>
              </tr>
            ))
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
