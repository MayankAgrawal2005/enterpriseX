'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { getStockableProductOptions } from '@/lib/stockable-products';
import { StockableProductSelect } from '@/components/StockableProductSelect';

export default function StockAdjustmentsPage() {
  const qc = useQueryClient();
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.adjustments,
    queryFn: () => apiFetch<Array<{ id: string; adjustmentNumber: string; adjustmentType: string; reason: string; status: string; warehouse: { name: string } }>>('/inventory/adjustments'),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: QUERY_KEYS.warehouses,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/warehouses'),
  });
  const { data: products } = useQuery({
    queryKey: [...QUERY_KEYS.products, 'active'],
    queryFn: () => apiFetch<PaginatedResult<{
      id: string; sku: string; name: string; productType?: 'SIMPLE' | 'VARIABLE'; hasVariants?: boolean;
      unit?: { symbol: string; allowsFractionalQuantity: boolean }; availableStock: number;
      variants?: Array<{ id: string; sku: string; variantName: string; attributeValues?: Record<string, string>; status: string; availableStock: number }>;
    }>>('/master/products?activeOnly=true&pageSize=50'),
  });
  const stockableOptions = getStockableProductOptions(products?.items ?? []);

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ warehouseId: '', adjustmentType: 'DECREASE', reason: 'Damaged', detailedReason: 'Damaged during handling', selection: '', adjustmentQuantity: '2' });
  const { data: warehouseStock = [] } = useQuery({
    queryKey: [...QUERY_KEYS.stock, form.warehouseId],
    queryFn: () => apiFetch<Array<{ productId: string; variantId: string | null; availableQuantity: number }>>(`/inventory/on-hand?warehouseId=${encodeURIComponent(form.warehouseId)}`),
    enabled: Boolean(form.warehouseId),
  });
  const selectedOption = stockableOptions.find((option) => option.key === form.selection);
  const selectedAvailability = selectedOption
    ? warehouseStock.find((balance) => balance.productId === selectedOption.productId && balance.variantId === selectedOption.variantId)?.availableQuantity ?? 0
    : undefined;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const option = stockableOptions.find((item) => item.key === form.selection);
      if (!option) {
        toast.error('Select a stockable product or variant.');
        return;
      }
      await apiFetch('/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: form.warehouseId,
          adjustmentType: form.adjustmentType,
          reason: form.reason,
          detailedReason: form.detailedReason,
          submitForApproval: true,
          lines: [{ productId: option.productId, variantId: option.variantId, adjustmentQuantity: Number(form.adjustmentQuantity) }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.adjustments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      toast.success('Stock adjustment submitted for approval.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create adjustment.');
    }
  }

  async function postAdj(id: string) {
    try {
      await apiFetch(`/inventory/adjustments/${id}/post`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.adjustments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stock });
      toast.success('Stock adjustment posted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Post failed.');
    }
  }

  return (
    <AppShell title="Stock Adjustments">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Approval-controlled inventory adjustments.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Create Stock Adjustment</button>
        </div>

        {showAdd && (
          <form onSubmit={create} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Warehouse</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select value={form.adjustmentType} onChange={(e) => setForm({ ...form, adjustmentType: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
              <option value="DECREASE">Decrease</option>
              <option value="INCREASE">Increase</option>
            </select>
            <StockableProductSelect
              label="Product / SKU / Variant"
              options={stockableOptions}
              value={form.selection}
              className="text-xs font-medium"
              showAvailability={false}
              onChange={(selection) => setForm({ ...form, selection })}
            />
            <label className="text-xs font-medium">Quantity
            <input type="number" min="0.0001" step={stockableOptions.find((item) => item.key === form.selection)?.allowsFractionalQuantity ? '0.0001' : '1'} value={form.adjustmentQuantity} onChange={(e) => setForm({ ...form, adjustmentQuantity: e.target.value })} className="mt-1 px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            {selectedOption && form.warehouseId && <span className="text-[11px] text-[#64748B]">Available in warehouse: {selectedAvailability} {selectedOption.unitSymbol}</span>}
            </label>
            <input placeholder="Reason (e.g. Damaged)" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Detailed Reason" value={form.detailedReason} onChange={(e) => setForm({ ...form, detailedReason: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium w-fit">Submit for Approval</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Adjustment #</th><th className="p-3">Warehouse</th><th className="p-3">Type</th><th className="p-3">Reason</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {items.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-medium">{a.adjustmentNumber}</td>
                  <td className="p-3">{a.warehouse.name}</td>
                  <td className="p-3">{a.adjustmentType}</td>
                  <td className="p-3">{a.reason}</td>
                  <td className="p-3"><StatusPill status={a.status} /></td>
                  <td className="p-3 text-xs">
                    {a.status === 'APPROVED' && <button onClick={() => postAdj(a.id)} className="text-[#287D64] font-semibold hover:underline">Post Adjustment</button>}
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
