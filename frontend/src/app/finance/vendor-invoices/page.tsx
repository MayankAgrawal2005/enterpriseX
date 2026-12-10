'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface VendorInvoiceItem {
  id: string;
  invoiceNumber: string;
  vendorInvoiceNumber: string;
  grandTotalPaise: number;
  outstandingPaise: number;
  matchingStatus: string;
  status: string;
  vendor: { name: string };
  purchaseOrder: { poNumber: string };
}

export default function VendorInvoicesPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.vendorInvoices,
    queryFn: () => apiFetch<PaginatedResult<VendorInvoiceItem>>('/finance/vendor-invoices'),
  });
  const { data: pos } = useQuery({
    queryKey: QUERY_KEYS.purchaseOrders,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; poNumber: string; vendorId: string; vendor: { name: string } }>>('/procurement/purchase-orders?pageSize=50'),
  });
  const { data: grns } = useQuery({
    queryKey: QUERY_KEYS.goodsReceipts,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; grnNumber: string; purchaseOrder: { poNumber: string }; lines: Array<{ id: string; productId: string; acceptedQuantity: string; unitCostPaise: number; product: { name: string } }> }>>('/inventory/goods-receipts?pageSize=50'),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    poId: '',
    grnId: '',
    vendorInvoiceNumber: '',
    dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    taxRatePercent: '18',
    unitPriceRupees: '',
  });

  const selectedPo = pos?.items.find((p) => p.id === form.poId);
  const selectedGrn = grns?.items.find((g) => g.id === form.grnId);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPo || !selectedGrn) return;
    try {
      await apiFetch('/finance/vendor-invoices', {
        method: 'POST',
        body: JSON.stringify({
          vendorId: selectedPo.vendorId,
          vendorInvoiceNumber: form.vendorInvoiceNumber,
          purchaseOrderId: selectedPo.id,
          dueDate: form.dueDate,
          lines: selectedGrn.lines.map((l) => ({
            productId: l.productId,
            goodsReceiptLineId: l.id,
            quantity: Number(l.acceptedQuantity),
            unitPricePaise: form.unitPriceRupees ? rupeesToPaise(form.unitPriceRupees) : l.unitCostPaise,
            taxRatePercent: Number(form.taxRatePercent),
          })),
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendorInvoices });
      toast.success('Vendor invoice created.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create vendor invoice.');
    }
  }

  async function runMatch(id: string) {
    try {
      const res = await apiFetch<{ matchingStatus: string }>(`/finance/vendor-invoices/${id}/match`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendorInvoices });
      toast.success(`Matching result: ${res.matchingStatus}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Matching failed.');
    }
  }

  async function postInvoice(id: string) {
    try {
      await apiFetch(`/finance/vendor-invoices/${id}/post`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendorInvoices });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Vendor invoice posted to ledger.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Posting failed.');
    }
  }

  return (
    <AppShell title="Vendor Invoices">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Create vendor invoices, run three-way matching, and post payables.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Create Vendor Invoice</button>
        </div>

        {showAdd && (
          <form onSubmit={create} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <select value={form.poId} onChange={(e) => setForm({ ...form, poId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Purchase Order</option>
              {(pos?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.poNumber} — {p.vendor.name}</option>)}
            </select>
            <select value={form.grnId} onChange={(e) => setForm({ ...form, grnId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Posted Goods Receipt</option>
              {(grns?.items ?? []).map((g) => <option key={g.id} value={g.id}>{g.grnNumber} ({g.purchaseOrder.poNumber})</option>)}
            </select>
            <input placeholder="Vendor Invoice # (e.g. ABC-INV-001)" value={form.vendorInvoiceNumber} onChange={(e) => setForm({ ...form, vendorInvoiceNumber: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="number" placeholder="GST % (e.g. 18)" value={form.taxRatePercent} onChange={(e) => setForm({ ...form, taxRatePercent: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="number" placeholder="Unit Price Override (Optional INR)" value={form.unitPriceRupees} onChange={(e) => setForm({ ...form, unitPriceRupees: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium w-fit">Save Vendor Invoice</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Invoice #</th>
                <th className="p-3">Vendor Inv #</th>
                <th className="p-3">Vendor</th>
                <th className="p-3">PO #</th>
                <th className="p-3">Total</th>
                <th className="p-3">Outstanding</th>
                <th className="p-3">Matching</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={9} className="p-6 text-center text-[#64748B]">Loading vendor invoices...</td></tr>
              ) : (data?.items ?? []).length === 0 ? (
                <tr><td colSpan={9} className="p-6 text-center text-[#64748B]">No vendor invoices available.</td></tr>
              ) : (
                (data?.items ?? []).map((inv) => (
                <tr key={inv.id}>
                  <td className="p-3 font-medium">{inv.invoiceNumber}</td>
                  <td className="p-3">{inv.vendorInvoiceNumber}</td>
                  <td className="p-3">{inv.vendor.name}</td>
                  <td className="p-3">{inv.purchaseOrder.poNumber}</td>
                  <td className="p-3">{formatINR(inv.grandTotalPaise)}</td>
                  <td className="p-3 font-medium">{formatINR(inv.outstandingPaise)}</td>
                  <td className="p-3"><StatusPill status={inv.matchingStatus} /></td>
                  <td className="p-3"><StatusPill status={inv.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {inv.matchingStatus === 'PENDING' && <button onClick={() => runMatch(inv.id)} className="text-[#24465F] font-semibold hover:underline">Run Matching</button>}
                    {inv.status === 'MATCHED' && <button onClick={() => postInvoice(inv.id)} className="text-[#287D64] font-semibold hover:underline">Post Matched Invoice</button>}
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
