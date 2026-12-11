'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { calculateLineAmounts, formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { getStockableProductOptions } from '@/lib/stockable-products';
import { StockableProductSelect } from '@/components/StockableProductSelect';

interface PurchaseOrderLineDraft {
  selection: string;
  quantity: string;
  unitPrice: string;
}

function NewPoForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const requisitionId = params.get('requisitionId') || '';

  const { data: vendors } = useQuery({
    queryKey: [...QUERY_KEYS.vendors, 'active'],
    queryFn: () => apiFetch<PaginatedResult<{ id: string; name: string; code: string; state: string; paymentTerms: string; email: string | null }>>('/master/vendors?activeOnly=true&pageSize=50'),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: QUERY_KEYS.warehouses,
    queryFn: () => apiFetch<Array<{ id: string; name: string; state: string }>>('/admin/warehouses'),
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
          purchasePricePaise?: number;
          taxRate?: { percentage: number };
          unit?: { symbol: string; allowsFractionalQuantity: boolean };
          variants?: Array<{ id: string; sku: string; variantName: string; attributeValues?: Record<string, string>; purchasePricePaise?: number; status: string }>;
        }>
      >('/master/products?activeOnly=true&pageSize=50'),
  });
  const { data: requisition } = useQuery({
    queryKey: [...QUERY_KEYS.requisitions, requisitionId],
    queryFn: () => apiFetch<{
      id: string;
      requisitionNumber: string;
      status: string;
      branchId: string;
      departmentId: string;
      purpose: string;
      requiredByDate: string;
      lines: Array<{ productId: string; variantId: string | null; quantity: string; estimatedUnitPricePaise: number }>;
    }>(`/procurement/purchase-requisitions/${requisitionId}`),
    enabled: Boolean(requisitionId),
  });
  const stockableOptions = getStockableProductOptions(products?.items ?? []);

  const [form, setForm] = useState({
    vendorId: '',
    warehouseId: '',
    branchId: '',
    departmentId: '',
    expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    paymentTerms: 'NET_30',
    referenceNumber: '',
    notes: '',
  });
  const [lines, setLines] = useState<PurchaseOrderLineDraft[]>([{ selection: '', quantity: '1', unitPrice: '' }]);
  const [submitting, setSubmitting] = useState(false);
  const [submitAction, setSubmitAction] = useState<'draft' | 'submit' | null>(null);

  useEffect(() => {
    if (!requisition || requisition.status !== 'APPROVED' || lines.some((line) => line.selection)) return;
    setForm((current) => ({
      ...current,
      branchId: requisition.branchId,
      departmentId: requisition.departmentId,
      expectedDeliveryDate: requisition.requiredByDate.slice(0, 10),
      notes: requisition.purpose,
    }));
    setLines(requisition.lines.map((line) => ({
      selection: `${line.productId}:${line.variantId ?? ''}`,
      quantity: String(Number(line.quantity)),
      unitPrice: (line.estimatedUnitPricePaise / 100).toFixed(2),
    })));
  }, [requisition, lines]);

  const selectedVendor = vendors?.items.find((vendor) => vendor.id === form.vendorId);
  const selectedWarehouse = warehouses.find((warehouse) => warehouse.id === form.warehouseId);
  const isInterState = Boolean(selectedVendor && selectedWarehouse &&
    selectedVendor.state.trim().toLowerCase() !== selectedWarehouse.state.trim().toLowerCase());
  const totals = lines.reduce((summary, line) => {
    const option = stockableOptions.find((item) => item.key === line.selection);
    const quantity = Number(line.quantity);
    if (!option || !Number.isFinite(quantity) || quantity <= 0) return summary;
    const amounts = calculateLineAmounts({
      quantity,
      unitPricePaise: rupeesToPaise(line.unitPrice || '0'),
      taxRatePercent: option.taxRatePercent,
      isInterState,
    });
    return {
      subtotal: summary.subtotal + amounts.grossPaise,
      taxable: summary.taxable + amounts.taxablePaise,
      cgst: summary.cgst + amounts.cgstPaise,
      sgst: summary.sgst + amounts.sgstPaise,
      igst: summary.igst + amounts.igstPaise,
      totalTax: summary.totalTax + amounts.taxPaise,
      grandTotal: summary.grandTotal + amounts.totalPaise,
    };
  }, { subtotal: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, grandTotal: 0 });

  async function handleSubmit(submitForApproval: boolean) {
    setSubmitting(true);
    setSubmitAction(submitForApproval ? 'submit' : 'draft');
    try {
      if (!form.vendorId || !form.warehouseId || !form.branchId || !form.departmentId || !form.expectedDeliveryDate ||
        lines.some((line) => !line.selection || !line.quantity || !line.unitPrice)) {
        toast.error('Complete all required Purchase Order fields before saving.');
        return;
      }
      if (!lines.length || lines.some((line) => !line.selection)) {
        toast.error('Select a stockable product or variant for every line.');
        return;
      }
      if (new Set(lines.map((line) => line.selection)).size !== lines.length) {
        toast.error('Remove duplicate product or variant lines.');
        return;
      }
      await apiFetch('/procurement/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          vendorId: form.vendorId,
          requisitionId: requisitionId || null,
          warehouseId: form.warehouseId,
          branchId: form.branchId,
          departmentId: form.departmentId,
          expectedDeliveryDate: form.expectedDeliveryDate,
          paymentTerms: form.paymentTerms,
          referenceNumber: form.referenceNumber || undefined,
          notes: form.notes || undefined,
          submitForApproval,
          lines: lines.map((line) => {
            const option = stockableOptions.find((item) => item.key === line.selection)!;
            return {
              productId: option.productId,
              variantId: option.variantId,
              orderedQuantity: Number(line.quantity),
              unitPricePaise: rupeesToPaise(line.unitPrice),
            };
          }),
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
      setSubmitAction(null);
    }
  }

  function cancelForm() {
    const changed = Boolean(form.vendorId || form.warehouseId || form.branchId || form.departmentId ||
      form.referenceNumber || form.notes || lines.some((line) => line.selection || line.unitPrice));
    if (changed && !window.confirm('Discard unsaved purchase order details?')) return;
    router.push('/procurement/purchase-orders');
  }

  return (
    <div className="ex-card p-6 max-w-5xl space-y-4">
      {requisitionId && requisition && (
        <div className="rounded-lg border border-[#B8D7C6] bg-[#E4F1E9] px-4 py-3 text-sm">
          Linked Purchase Requisition: <strong>{requisition.requisitionNumber}</strong>
          <span className="ml-2 text-xs text-[#64748B]">Approved quantities and stockable SKUs are preserved.</span>
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="text-xs font-medium">Supplier / Vendor <span className="text-red-600">*</span>
          <select aria-label="Supplier / Vendor" value={form.vendorId} onChange={(e) => {
            const vendorId = e.target.value;
            const vendor = vendors?.items.find((item) => item.id === vendorId);
            setForm({ ...form, vendorId, paymentTerms: vendor?.paymentTerms ?? form.paymentTerms });
          }} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Vendor</option>
            {(vendors?.items ?? []).map((v) => <option key={v.id} value={v.id}>{v.code} — {v.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Delivery Warehouse <span className="text-red-600">*</span>
          <select aria-label="Delivery Warehouse" value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Receiving Warehouse</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Branch <span className="text-red-600">*</span>
          <select aria-label="Branch" value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Branch</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Department <span className="text-red-600">*</span>
          <select aria-label="Department" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
            <option value="">Select Department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium">Expected Delivery Date <span className="text-red-600">*</span>
          <input type="date" value={form.expectedDeliveryDate} onChange={(e) => setForm({ ...form, expectedDeliveryDate: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
        </label>
        <label className="text-xs font-medium">Payment Terms
          <select value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
            <option value="IMMEDIATE">Immediate</option><option value="NET_15">Net 15 Days</option>
            <option value="NET_30">Net 30 Days</option><option value="NET_45">Net 45 Days</option>
            <option value="NET_60">Net 60 Days</option>
          </select>
        </label>
        <label className="text-xs font-medium">Supplier Quotation Reference
          <input value={form.referenceNumber} onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
        </label>
        <label className="text-xs font-medium">Notes
          <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
        </label>
      </div>

      <div className="border-t border-[#E4E0D6] pt-4 space-y-3">
        {lines.map((line, index) => {
          const option = stockableOptions.find((item) => item.key === line.selection);
          const lineAmounts = option && Number(line.quantity) > 0
            ? calculateLineAmounts({
                quantity: Number(line.quantity),
                unitPricePaise: rupeesToPaise(line.unitPrice || '0'),
                taxRatePercent: option.taxRatePercent,
                isInterState,
              })
            : null;
          return (
            <div key={index} className="grid sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] gap-3 items-end rounded-lg border border-[#E4E0D6] p-3">
              <StockableProductSelect
                label={`Product / SKU / Variant ${index + 1}`}
                options={stockableOptions}
                value={line.selection}
                priceMode="purchase"
                disabled={Boolean(requisitionId)}
                disabledKeys={lines.filter((_, i) => i !== index).map((other) => other.selection)}
                className="text-xs font-medium"
                onChange={(selection) => {
                  const selectedOption = stockableOptions.find((item) => item.key === selection);
                  setLines(lines.map((item, i) => i === index ? {
                    ...item,
                    selection,
                    unitPrice: selectedOption?.purchasePricePaise !== undefined ? (selectedOption.purchasePricePaise / 100).toFixed(2) : '',
                  } : item));
                }}
              />
              <label className="text-xs font-medium">Quantity <span className="text-red-600">*</span>
                <input type="number" min="0.0001" step={option?.allowsFractionalQuantity ? '0.0001' : '1'} value={line.quantity} readOnly={Boolean(requisitionId)} onChange={(e) => setLines(lines.map((item, i) => i === index ? { ...item, quantity: e.target.value } : item))} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
                {option && <span className="text-[11px] text-[#64748B]">Unit: {option.unitSymbol}</span>}
              </label>
              <label className="text-xs font-medium">Agreed Unit Purchase Price (INR) <span className="text-red-600">*</span>
                <input type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => setLines(lines.map((item, i) => i === index ? { ...item, unitPrice: e.target.value } : item))} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
                {option && <span className="text-[11px] text-[#64748B]">Configured tax: {option.taxRatePercent}%</span>}
              </label>
              <div className="flex items-center justify-between gap-3 sm:block">
                <div className="text-xs font-medium">Line Total</div>
                <div className="text-sm font-semibold">{formatINR(lineAmounts?.totalPaise ?? 0)}</div>
                <button type="button" aria-label={`Remove item ${index + 1}`} disabled={Boolean(requisitionId) || lines.length === 1} onClick={() => setLines(lines.filter((_, i) => i !== index))} className="mt-1 text-xs text-[#991B1B] disabled:opacity-40">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
        <button type="button" disabled={Boolean(requisitionId)} onClick={() => setLines([...lines, { selection: '', quantity: '1', unitPrice: '' }])} className="px-3 py-2 text-sm rounded-lg border border-[#E4E0D6] inline-flex items-center gap-1 disabled:opacity-40">
          <Plus className="h-4 w-4" /> Add Item
        </button>
      </div>

      <div className="ex-card p-4 max-w-sm ml-auto space-y-1 text-sm">
        <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(totals.subtotal)}</span></div>
        <div className="flex justify-between"><span>Taxable Amount</span><span>{formatINR(totals.taxable)}</span></div>
        {isInterState ? (
          <div className="flex justify-between"><span>IGST</span><span>{formatINR(totals.igst)}</span></div>
        ) : (
          <>
            <div className="flex justify-between"><span>CGST</span><span>{formatINR(totals.cgst)}</span></div>
            <div className="flex justify-between"><span>SGST</span><span>{formatINR(totals.sgst)}</span></div>
          </>
        )}
        <div className="flex justify-between"><span>Total Tax</span><span>{formatINR(totals.totalTax)}</span></div>
        <div className="flex justify-between font-bold text-base pt-2 border-t border-[#E4E0D6]"><span>Grand Total</span><span>{formatINR(totals.grandTotal)}</span></div>
      </div>

      <div className="flex gap-3 pt-2">
        <button disabled={submitting} onClick={() => void handleSubmit(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6] inline-flex items-center gap-2">
          {submitAction === 'draft' && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitAction === 'draft' ? 'Saving Draft...' : 'Save Draft'}
        </button>
        <button disabled={submitting} onClick={() => void handleSubmit(true)} className="ex-btn-primary px-5 py-2 text-sm font-medium inline-flex items-center gap-2">
          {submitAction === 'submit' && <Loader2 className="h-4 w-4 animate-spin" />}
          {submitAction === 'submit' ? 'Submitting for Approval...' : 'Submit for Approval'}
        </button>
        <button type="button" disabled={submitting} onClick={cancelForm} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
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
