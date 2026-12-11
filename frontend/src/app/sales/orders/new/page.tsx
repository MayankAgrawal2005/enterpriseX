'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { getStockableProductOptions } from '@/lib/stockable-products';
import { StockableProductSelect } from '@/components/StockableProductSelect';

function NewSalesOrderForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const initialProductId = params.get('productId') || '';
  const initialVariantId = params.get('variantId') || '';

  const { data: customers } = useQuery({
    queryKey: [...QUERY_KEYS.customers, 'active'],
    queryFn: () => apiFetch<PaginatedResult<{ id: string; code: string; name: string }>>('/master/customers?activeOnly=true&pageSize=50'),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: QUERY_KEYS.warehouses,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/warehouses'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/departments'),
  });
  const { data: products } = useQuery({
    queryKey: [...QUERY_KEYS.products, 'active'],
    queryFn: () =>
      apiFetch<
        PaginatedResult<{
          id: string;
          sku: string;
          name: string;
          productType?: 'SIMPLE' | 'VARIABLE';
          hasVariants?: boolean;
          sellingPricePaise: number;
          availableStock: number;
          unit?: { symbol: string; allowsFractionalQuantity: boolean };
          taxRate?: { percentage: number };
          variants?: Array<{ id: string; sku: string; variantName: string; attributeValues?: Record<string, string>; sellingPricePaise: number }>;
        }>
      >('/master/products?activeOnly=true&pageSize=50'),
  });

  const [form, setForm] = useState({
    customerId: '',
    warehouseId: '',
    branchId: '',
    departmentId: '',
    expectedDeliveryDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
    productId: initialProductId,
    variantId: initialVariantId,
    orderedQuantity: '5',
    unitPrice: '',
  });
  const [submitting, setSubmitting] = useState<'draft' | 'approval' | null>(null);
  const stockableOptions = getStockableProductOptions(products?.items ?? []);
  const selectedOption = stockableOptions.find((option) => option.key === `${form.productId}:${form.variantId}`);
  const selectedSellingPricePaise = selectedOption?.sellingPricePaise;
  const { data: warehouseStock = [] } = useQuery({
    queryKey: [...QUERY_KEYS.stock, form.warehouseId],
    queryFn: () => apiFetch<Array<{ productId: string; variantId: string | null; availableQuantity: number }>>(`/inventory/on-hand?warehouseId=${encodeURIComponent(form.warehouseId)}`),
    enabled: Boolean(form.warehouseId),
  });
  const selectedAvailability = selectedOption
    ? warehouseStock.find((balance) => balance.productId === selectedOption.productId && balance.variantId === selectedOption.variantId)?.availableQuantity ?? 0
    : undefined;

  useEffect(() => {
    if (selectedSellingPricePaise === undefined || form.unitPrice) return;
    setForm((current) => ({
      ...current,
      unitPrice: (selectedSellingPricePaise / 100).toFixed(2),
    }));
  }, [selectedSellingPricePaise, form.unitPrice]);

  async function submit(submitForApproval: boolean) {
    if (submitting) return;
    setSubmitting(submitForApproval ? 'approval' : 'draft');
    try {
      await apiFetch('/sales/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerId: form.customerId,
          warehouseId: form.warehouseId,
          branchId: form.branchId,
          departmentId: form.departmentId,
          expectedDeliveryDate: form.expectedDeliveryDate,
          submitForApproval,
          lines: [{ productId: form.productId, variantId: form.variantId || null, orderedQuantity: Number(form.orderedQuantity), unitPricePaise: rupeesToPaise(form.unitPrice) }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      toast.success(submitForApproval ? 'Sales Order submitted for approval.' : 'Draft saved.');
      router.push('/sales/orders');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create Sales Order.');
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="ex-card p-6 max-w-4xl space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="text-xs font-medium">Customer
          <select value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Customer</option>
            {(customers?.items ?? []).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Fulfillment Warehouse
          <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Warehouse</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Branch
          <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Branch</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Department
          <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Expected Delivery Date
          <input type="date" value={form.expectedDeliveryDate} onChange={(e) => setForm({ ...form, expectedDeliveryDate: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
        </label>
      </div>
      <div className="border-t border-[#E4E0D6] pt-4 grid sm:grid-cols-4 gap-3">
        <StockableProductSelect
          label="Product / SKU / Variant"
          options={stockableOptions}
          value={form.productId ? `${form.productId}:${form.variantId}` : ''}
          priceMode="selling"
          showAvailability={false}
          className="sm:col-span-2"
          onChange={(selection) => {
            const option = stockableOptions.find((item) => item.key === selection);
            setForm({
              ...form,
              productId: option?.productId ?? '',
              variantId: option?.variantId ?? '',
              unitPrice: option?.sellingPricePaise !== undefined ? (option.sellingPricePaise / 100).toFixed(2) : '',
            });
          }}
        />
        <label className="text-xs font-medium">Quantity
          <input type="number" min="0.0001" step={selectedOption?.allowsFractionalQuantity ? '0.0001' : '1'} value={form.orderedQuantity} onChange={(e) => setForm({ ...form, orderedQuantity: e.target.value })} className="mt-1 px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm w-full" required />
        </label>
        <label className="text-xs font-medium">Unit Selling Price (INR)
          <input type="number" min="0" step="0.01" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="mt-1 px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm w-full" required />
          {selectedOption && <span className="text-[11px] text-[#64748B]">Tax: {selectedOption.taxRatePercent}%</span>}
          {selectedOption && form.warehouseId && <span className="text-[11px] text-[#64748B]">Available at selected warehouse: {selectedAvailability} {selectedOption.unitSymbol}</span>}
        </label>
      </div>
      <div className="flex gap-3">
        <button disabled={Boolean(submitting)} onClick={() => submit(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6] disabled:opacity-50">
          {submitting === 'draft' ? 'Saving Draft...' : 'Save Draft'}
        </button>
        <button disabled={Boolean(submitting)} onClick={() => submit(true)} className="ex-btn-primary px-5 py-2 text-sm font-medium disabled:opacity-50">
          {submitting === 'approval' ? 'Submitting for Approval...' : 'Submit for Approval'}
        </button>
      </div>
    </div>
  );
}

export default function NewSalesOrderPage() {
  return (
    <AppShell title="Create Sales Order">
      <Suspense fallback={<p className="text-sm">Loading...</p>}>
        <NewSalesOrderForm />
      </Suspense>
    </AppShell>
  );
}
