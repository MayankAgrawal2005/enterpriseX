'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { getStockableProductOptions } from '@/lib/stockable-products';
import { StockableProductSelect } from '@/components/StockableProductSelect';

export default function QuotationsPage() {
  const qc = useQueryClient();
  const [creating, setCreating] = React.useState(false);
  const [form, setForm] = React.useState({
    customerId: '',
    branchId: '',
    validUntil: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    productId: '',
    variantId: '',
    quantity: '1',
    unitPrice: '',
    notes: '',
  });
  const { data: customers } = useQuery({
    queryKey: [...QUERY_KEYS.customers, 'active'],
    queryFn: () => apiFetch<PaginatedResult<{ id: string; code: string; name: string }>>('/master/customers?activeOnly=true&pageSize=50'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/branches'),
  });
  const { data: products } = useQuery({
    queryKey: [...QUERY_KEYS.products, 'active'],
    queryFn: () =>
      apiFetch<PaginatedResult<{
        id: string;
        sku: string;
        name: string;
        productType?: 'SIMPLE' | 'VARIABLE';
        hasVariants?: boolean;
        sellingPricePaise: number;
        variants?: Array<{ id: string; sku: string; variantName: string; attributeValues?: Record<string, string>; sellingPricePaise: number }>;
        unit?: { symbol: string; allowsFractionalQuantity: boolean };
        taxRate?: { percentage: number };
      }>>('/master/products?activeOnly=true&pageSize=50'),
  });
  const productOptions = getStockableProductOptions(products?.items ?? []);
  const selectedProduct = productOptions.find((option) => option.key === `${form.productId}:${form.variantId}`);

  const { data } = useQuery({
    queryKey: QUERY_KEYS.quotations,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; quotationNumber: string; grandTotalPaise: number; status: string; customer: { name: string } }>>('/sales/quotations'),
  });

  async function createQuotation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      await apiFetch('/sales/quotations', {
        method: 'POST',
        body: JSON.stringify({
          customerId: form.customerId,
          branchId: form.branchId,
          validUntil: form.validUntil,
          notes: form.notes || undefined,
          lines: [{
            productId: form.productId,
            variantId: form.variantId || null,
            quantity: Number(form.quantity),
            unitPricePaise: rupeesToPaise(form.unitPrice),
          }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations });
      toast.success('Sales quotation created.');
      setForm((current) => ({ ...current, notes: '' }));
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create quotation.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <AppShell title="Quotations">
      <form onSubmit={createQuotation} className="ex-card p-5 mb-4 space-y-4">
        <h2 className="font-semibold text-sm text-[#202C36]">Create Sales Quotation</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="text-xs font-medium">Customer
            <select value={form.customerId} onChange={(event) => setForm({ ...form, customerId: event.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Customer</option>
              {(customers?.items ?? []).map((customer) => <option key={customer.id} value={customer.id}>{customer.code} — {customer.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium">Branch
            <select value={form.branchId} onChange={(event) => setForm({ ...form, branchId: event.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Branch</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium">Valid Until
            <input type="date" min={new Date().toISOString().slice(0, 10)} value={form.validUntil} onChange={(event) => setForm({ ...form, validUntil: event.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
          </label>
          <StockableProductSelect
            label="Product / SKU / Variant"
            options={productOptions}
            value={form.productId ? `${form.productId}:${form.variantId}` : ''}
            priceMode="selling"
            className="sm:col-span-2"
            onChange={(selection) => {
              const option = productOptions.find((item) => item.key === selection);
              setForm({
                ...form,
                productId: option?.productId ?? '',
                variantId: option?.variantId ?? '',
                unitPrice: option?.sellingPricePaise !== undefined ? (option.sellingPricePaise / 100).toFixed(2) : '',
              });
            }}
          />
          <label className="text-xs font-medium">Quantity
            <input type="number" min="0.0001" step={selectedProduct?.allowsFractionalQuantity ? '0.0001' : '1'} value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
          </label>
          <label className="text-xs font-medium">Unit Price (INR)
            <input type="number" min="0" step="0.01" value={form.unitPrice} onChange={(event) => setForm({ ...form, unitPrice: event.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
          </label>
          <label className="text-xs font-medium sm:col-span-2 lg:col-span-3">Notes
            <textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} rows={2} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </label>
        </div>
        <button type="submit" disabled={creating || !form.productId} className="ex-btn-primary px-4 py-2 text-sm font-medium disabled:opacity-50">
          {creating ? 'Creating Quotation...' : 'Create Quotation'}
        </button>
      </form>
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Quotation #</th><th className="p-3">Customer</th><th className="p-3">Grand Total</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {(data?.items ?? []).length === 0 ? (
              <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No quotations created yet.</td></tr>
            ) : (
              data?.items.map((q) => (
                <tr key={q.id}>
                  <td className="p-3 font-medium">{q.quotationNumber}</td>
                  <td className="p-3">{q.customer.name}</td>
                  <td className="p-3">{formatINR(q.grandTotalPaise)}</td>
                  <td className="p-3"><StatusPill status={q.status} /></td>
                  <td className="p-3 text-xs"><a href={`/api/v1/sales/quotations/${q.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">PDF</a></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
