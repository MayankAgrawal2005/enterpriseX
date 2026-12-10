'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

function NewPoForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const requisitionId = params.get('requisitionId') || '';

  const { data: vendors } = useQuery({
    queryKey: [...QUERY_KEYS.vendors, 'active'],
    queryFn: () => apiFetch<PaginatedResult<{ id: string; name: string; code: string }>>('/master/vendors?activeOnly=true&pageSize=50'),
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
          purchasePricePaise?: number;
          variants?: Array<{ id: string; sku: string; variantName: string; purchasePricePaise?: number }>;
        }>
      >('/master/products?activeOnly=true&pageSize=50'),
  });

  const [form, setForm] = useState({
    vendorId: '',
    warehouseId: '',
    branchId: '',
    departmentId: '',
    expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    productId: '',
    variantId: '',
    orderedQuantity: '10',
    unitPrice: '2000',
  });
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(submitForApproval: boolean) {
    setSubmitting(true);
    try {
      await apiFetch('/procurement/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          vendorId: form.vendorId,
          requisitionId: requisitionId || null,
          warehouseId: form.warehouseId,
          branchId: form.branchId,
          departmentId: form.departmentId,
          expectedDeliveryDate: form.expectedDeliveryDate,
          submitForApproval,
          lines: [
            {
              productId: form.productId,
              variantId: form.variantId || null,
              orderedQuantity: Number(form.orderedQuantity),
              unitPricePaise: rupeesToPaise(form.unitPrice),
            },
          ],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.purchaseOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      toast.success(submitForApproval ? 'Purchase Order submitted for approval.' : 'Purchase Order draft saved.');
      router.push('/procurement/purchase-orders');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create Purchase Order.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="ex-card p-6 max-w-4xl space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <select value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
          <option value="">Select Vendor</option>
          {(vendors?.items ?? []).map((v) => <option key={v.id} value={v.id}>{v.code} — {v.name}</option>)}
        </select>
        <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
          <option value="">Select Receiving Warehouse</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
          <option value="">Select Branch</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
          <option value="">Select Department</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <input type="date" value={form.expectedDeliveryDate} onChange={(e) => setForm({ ...form, expectedDeliveryDate: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
      </div>

      <div className="border-t border-[#E4E0D6] pt-4 grid sm:grid-cols-4 gap-3">
        <select
          value={form.productId}
          onChange={(e) => {
            const p = products?.items.find((x) => x.id === e.target.value);
            setForm({
              ...form,
              productId: e.target.value,
              variantId: '',
              unitPrice: p?.purchasePricePaise !== undefined ? String(p.purchasePricePaise / 100) : form.unitPrice,
            });
          }}
          className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
          required
        >
          <option value="">Select Product</option>
          {(products?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
        </select>
        {(() => {
          const selectedProd = products?.items.find((x) => x.id === form.productId);
          if (!selectedProd?.variants?.length) return null;
          return (
            <select
              value={form.variantId}
              onChange={(e) => {
                const v = selectedProd.variants?.find((x) => x.id === e.target.value);
                setForm({
                  ...form,
                  variantId: e.target.value,
                  unitPrice: v?.purchasePricePaise !== undefined ? String(v.purchasePricePaise / 100) : form.unitPrice,
                });
              }}
              className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
              required
            >
              <option value="">Select Variant</option>
              {selectedProd.variants.map((v) => (
                <option key={v.id} value={v.id}>{v.sku} — {v.variantName}</option>
              ))}
            </select>
          );
        })()}
        <input type="number" placeholder="Quantity" value={form.orderedQuantity} onChange={(e) => setForm({ ...form, orderedQuantity: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
        <input type="number" placeholder="Unit Price (INR)" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
      </div>

      <div className="flex gap-3 pt-2">
        <button disabled={submitting} onClick={() => handleSubmit(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Save Draft</button>
        <button disabled={submitting} onClick={() => handleSubmit(true)} className="ex-btn-primary px-5 py-2 text-sm font-medium">
          {submitting ? 'Submitting...' : 'Submit for Approval'}
        </button>
      </div>
    </div>
  );
}

export default function NewPurchaseOrderPage() {
  return (
    <AppShell title="Create Purchase Order">
      <Suspense fallback={<p className="text-sm">Loading...</p>}>
        <NewPoForm />
      </Suspense>
    </AppShell>
  );
}
