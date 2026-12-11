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

interface TransferItem {
  id: string;
  transferNumber: string;
  reason: string;
  status: string;
  sourceWarehouse: { name: string };
  destinationWarehouse: { name: string };
}

export default function StockTransfersPage() {
  const qc = useQueryClient();
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.transfers,
    queryFn: () => apiFetch<TransferItem[]>('/inventory/transfers'),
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
  const [form, setForm] = useState({ sourceWarehouseId: '', destinationWarehouseId: '', selection: '', transferQuantity: '3', reason: 'Inter-warehouse replenishment' });
  const { data: sourceStock = [] } = useQuery({
    queryKey: [...QUERY_KEYS.stock, form.sourceWarehouseId],
    queryFn: () => apiFetch<Array<{ productId: string; variantId: string | null; availableQuantity: number }>>(`/inventory/on-hand?warehouseId=${encodeURIComponent(form.sourceWarehouseId)}`),
    enabled: Boolean(form.sourceWarehouseId),
  });
  const selectedOption = stockableOptions.find((option) => option.key === form.selection);
  const selectedAvailability = selectedOption
    ? sourceStock.find((balance) => balance.productId === selectedOption.productId && balance.variantId === selectedOption.variantId)?.availableQuantity ?? 0
    : undefined;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const option = stockableOptions.find((item) => item.key === form.selection);
      if (!option) {
        toast.error('Select a stockable product or variant.');
        return;
      }
      await apiFetch('/inventory/transfers', {
        method: 'POST',
        body: JSON.stringify({
          sourceWarehouseId: form.sourceWarehouseId,
          destinationWarehouseId: form.destinationWarehouseId,
          reason: form.reason,
          lines: [{ productId: option.productId, variantId: option.variantId, transferQuantity: Number(form.transferQuantity) }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.transfers });
      toast.success('Stock transfer created.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create transfer.');
    }
  }

  async function action(id: string, type: 'dispatch' | 'receive') {
    try {
      await apiFetch(`/inventory/transfers/${id}/${type}`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.transfers });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stock });
      toast.success(`Transfer ${type}ed.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Action failed.');
    }
  }

  return (
    <AppShell title="Stock Transfers">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Transfer stock safely between organization warehouses.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Create Stock Transfer</button>
        </div>

        {showAdd && (
          <form onSubmit={create} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <select value={form.sourceWarehouseId} onChange={(e) => setForm({ ...form, sourceWarehouseId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Source Warehouse</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select value={form.destinationWarehouseId} onChange={(e) => setForm({ ...form, destinationWarehouseId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Destination Warehouse</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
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
            <input type="number" min="0.0001" step={stockableOptions.find((item) => item.key === form.selection)?.allowsFractionalQuantity ? '0.0001' : '1'} value={form.transferQuantity} onChange={(e) => setForm({ ...form, transferQuantity: e.target.value })} className="mt-1 px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            {selectedOption && form.sourceWarehouseId && <span className="text-[11px] text-[#64748B]">Available at source: {selectedAvailability} {selectedOption.unitSymbol}</span>}
            </label>
            <input placeholder="Reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm sm:col-span-2" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium w-fit">Save Transfer</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Transfer #</th><th className="p-3">Source</th><th className="p-3">Destination</th><th className="p-3">Reason</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {items.map((t) => (
                <tr key={t.id}>
                  <td className="p-3 font-medium">{t.transferNumber}</td>
                  <td className="p-3">{t.sourceWarehouse.name}</td>
                  <td className="p-3">{t.destinationWarehouse.name}</td>
                  <td className="p-3">{t.reason}</td>
                  <td className="p-3"><StatusPill status={t.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {t.status === 'APPROVED' && <button onClick={() => action(t.id, 'dispatch')} className="text-[#24465F] font-semibold hover:underline">Dispatch Transfer</button>}
                    {t.status === 'IN_TRANSIT' && <button onClick={() => action(t.id, 'receive')} className="text-[#287D64] font-semibold hover:underline">Receive Transfer</button>}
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
