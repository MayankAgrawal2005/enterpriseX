'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface ProductItem {
  id: string;
  sku: string;
  name: string;
  category: { id: string; name: string };
  unit: { id: string; symbol: string };
  taxRate: { id: string; name: string; percentage: number };
  purchasePricePaise?: number;
  sellingPricePaise: number;
  reorderLevel: number;
  availableStock: number;
  status: string;
}

export default function ProductsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSellingRupees, setEditSellingRupees] = useState('');
  const [form, setForm] = useState({
    name: '',
    sku: '',
    categoryId: '',
    unitId: '',
    taxRateId: '',
    purchasePrice: '',
    sellingPrice: '',
    reorderLevel: '10',
  });

  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.products, search],
    queryFn: () => apiFetch<PaginatedResult<ProductItem>>(`/master/products?search=${encodeURIComponent(search)}`),
  });
  const { data: categories = [] } = useQuery({
    queryKey: QUERY_KEYS.categories,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/categories'),
  });
  const { data: units = [] } = useQuery({
    queryKey: QUERY_KEYS.units,
    queryFn: () => apiFetch<Array<{ id: string; symbol: string; name: string }>>('/admin/units'),
  });
  const { data: taxRates = [] } = useQuery({
    queryKey: QUERY_KEYS.taxRates,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/tax-rates'),
  });

  async function invalidateAll() {
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.products });
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/master/products', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          sku: form.sku,
          categoryId: form.categoryId,
          unitId: form.unitId,
          taxRateId: form.taxRateId,
          purchasePricePaise: rupeesToPaise(form.purchasePrice),
          sellingPricePaise: rupeesToPaise(form.sellingPrice),
          reorderLevel: Number(form.reorderLevel),
        }),
      });
      await invalidateAll();
      toast.success('Product created successfully.');
      setShowAdd(false);
      setForm({ name: '', sku: '', categoryId: '', unitId: '', taxRateId: '', purchasePrice: '', sellingPrice: '', reorderLevel: '10' });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create product.');
    }
  }

  async function handleUpdatePrice(id: string) {
    try {
      await apiFetch(`/master/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ sellingPricePaise: rupeesToPaise(editSellingRupees) }),
      });
      await invalidateAll();
      toast.success('Product selling price updated.');
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Update failed.');
    }
  }

  async function handleArchiveToggle(p: ProductItem) {
    await apiFetch(`/master/products/${p.id}/${p.status === 'ACTIVE' ? 'archive' : 'restore'}`, { method: 'POST' });
    await invalidateAll();
    toast.success(p.status === 'ACTIVE' ? 'Product archived.' : 'Product restored.');
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/master/products/${id}`, { method: 'DELETE' });
      await invalidateAll();
      toast.success('Product deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete product.');
    }
  }

  return (
    <AppShell title="Products">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by SKU or product name..."
            className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72"
          />
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Product
          </button>
        </div>

        {showAdd && (
          <form onSubmit={handleCreate} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Product Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="SKU (e.g. PRD-006)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Unit</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}
            </select>
            <select value={form.taxRateId} onChange={(e) => setForm({ ...form, taxRateId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Tax Rate</option>
              {taxRates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input type="number" step="0.01" placeholder="Default Purchase Price (INR)" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="number" step="0.01" placeholder="Default Selling Price (INR)" value={form.sellingPrice} onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="number" placeholder="Reorder Level" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium">Save Product</button>
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">SKU</th>
                <th className="p-3">Product Name</th>
                <th className="p-3">Category</th>
                <th className="p-3">Unit</th>
                <th className="p-3">Purchase Price</th>
                <th className="p-3">Selling Price</th>
                <th className="p-3">Available Stock</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-medium">{p.sku}</td>
                  <td className="p-3">{p.name}</td>
                  <td className="p-3">{p.category.name}</td>
                  <td className="p-3">{p.unit.symbol}</td>
                  <td className="p-3">{p.purchasePricePaise !== undefined ? formatINR(p.purchasePricePaise) : '-'}</td>
                  <td className="p-3">
                    {editingId === p.id ? (
                      <div className="flex gap-1">
                        <input value={editSellingRupees} onChange={(e) => setEditSellingRupees(e.target.value)} className="w-20 px-2 py-1 border rounded text-xs" />
                        <button onClick={() => handleUpdatePrice(p.id)} className="text-xs text-[#287D64] font-semibold">Save</button>
                      </div>
                    ) : (
                      formatINR(p.sellingPricePaise)
                    )}
                  </td>
                  <td className="p-3 font-medium">{p.availableStock} {p.unit.symbol}</td>
                  <td className="p-3"><StatusPill status={p.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    <button onClick={() => { setEditingId(p.id); setEditSellingRupees(String(p.sellingPricePaise / 100)); }} className="text-[#24465F] hover:underline">Edit</button>
                    <button onClick={() => handleArchiveToggle(p)} className="text-[#64748B] hover:underline">{p.status === 'ACTIVE' ? 'Archive' : 'Restore'}</button>
                    <button onClick={() => handleDelete(p.id)} className="text-[#991B1B] hover:underline">Delete</button>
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
