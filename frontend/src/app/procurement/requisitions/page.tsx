'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { getStockableProductOptions } from '@/lib/stockable-products';
import { StockableProductSelect } from '@/components/StockableProductSelect';

interface RequisitionItem {
  id: string;
  requisitionNumber: string;
  requestDate: string;
  purpose: string;
  priority: string;
  estimatedTotalPaise: number;
  status: string;
  department: { name: string };
  lines: Array<{ productId: string; variantId?: string | null; quantity: string; estimatedUnitPricePaise: number }>;
}

interface RequisitionLineDraft {
  selection: string;
  quantity: string;
  unitPrice: string;
}

interface RequisitionDetail {
  id: string;
  requisitionNumber: string;
  requestDate: string;
  requiredByDate: string;
  purpose: string;
  priority: string;
  estimatedTotalPaise: number;
  status: string;
  branch: { name: string };
  department: { name: string };
  lines: Array<{
    skuSnapshot: string;
    description: string;
    quantity: string;
    unitSymbolSnapshot: string;
    estimatedUnitPricePaise: number;
    estimatedLineTotalPaise: number;
    product: { name: string };
    variant?: { variantName: string; sku: string } | null;
  }>;
}

export default function PurchaseRequisitionsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [selectedRequisitionId, setSelectedRequisitionId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    branchId: '',
    departmentId: '',
    requiredByDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    purpose: '',
    priority: 'NORMAL',
  });
  const [lines, setLines] = useState<RequisitionLineDraft[]>([{ selection: '', quantity: '1', unitPrice: '' }]);
  const [savingAction, setSavingAction] = useState<'draft' | 'submit' | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedRequisitionId(new URLSearchParams(window.location.search).get('requisitionId'));
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.requisitions,
    queryFn: () => apiFetch<PaginatedResult<RequisitionItem>>('/procurement/purchase-requisitions'),
  });
  const { data: requisitionDetail, isLoading: isDetailLoading, isError: isDetailError, refetch: refetchDetail } = useQuery({
    queryKey: [...QUERY_KEYS.requisitions, selectedRequisitionId],
    queryFn: () => apiFetch<RequisitionDetail>(`/procurement/purchase-requisitions/${selectedRequisitionId}`),
    enabled: Boolean(selectedRequisitionId),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/departments'),
  });
  const { data: productsData } = useQuery({
    queryKey: [...QUERY_KEYS.products, 'active'],
    queryFn: () => apiFetch<PaginatedResult<{
      id: string;
      sku: string;
      name: string;
      productType?: 'SIMPLE' | 'VARIABLE';
      hasVariants?: boolean;
      purchasePricePaise?: number;
      taxRate?: { percentage: number };
      unit?: { symbol: string; allowsFractionalQuantity: boolean };
      variants?: Array<{ id: string; sku: string; variantName: string; attributeValues?: Record<string, string>; purchasePricePaise?: number; status: string }>;
    }>>('/master/products?activeOnly=true&pageSize=50'),
  });
  const stockableOptions = getStockableProductOptions(productsData?.items ?? []);
  const selectedLineTotals = lines.map((line) => {
    const quantity = Number(line.quantity);
    const unitPricePaise = line.unitPrice ? rupeesToPaise(line.unitPrice) : 0;
    return Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity * unitPricePaise) : 0;
  });
  const estimatedTotalPaise = selectedLineTotals.reduce((total, amount) => total + amount, 0);

  async function handleCreate(submitForApproval: boolean) {
    setSavingAction(submitForApproval ? 'submit' : 'draft');
    try {
      if (lines.some((line) => !line.selection)) {
        toast.error('Select a product or variant for every line.');
        return;
      }
      const selectedKeys = lines.map((line) => line.selection);
      if (new Set(selectedKeys).size !== selectedKeys.length) {
        toast.error('Remove duplicate product or variant lines.');
        return;
      }
      await apiFetch('/procurement/purchase-requisitions', {
        method: 'POST',
        body: JSON.stringify({
          branchId: form.branchId,
          departmentId: form.departmentId,
          requiredByDate: form.requiredByDate,
          purpose: form.purpose,
          priority: form.priority,
          submitForApproval,
          lines: lines.map((line) => {
            const option = stockableOptions.find((item) => item.key === line.selection)!;
            return {
              productId: option.productId,
              variantId: option.variantId,
              quantity: Number(line.quantity),
              estimatedUnitPricePaise: rupeesToPaise(line.unitPrice || '0'),
            };
          }),
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      toast.success(submitForApproval ? 'Requisition submitted for approval.' : 'Draft saved.');
      setShowAdd(false);
      setLines([{ selection: '', quantity: '1', unitPrice: '' }]);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create requisition.');
    } finally {
      setSavingAction(null);
    }
  }

  async function submitDraft(id: string) {
    setSubmittingId(id);
    try {
      await apiFetch(`/procurement/purchase-requisitions/${id}/submit`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      toast.success('Submitted for approval.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Submit failed.');
    } finally {
      setSubmittingId(null);
    }
  }

  function cancelForm() {
    const hasChanges = Boolean(form.branchId || form.departmentId || form.purpose || lines.some((line) => line.selection || line.unitPrice));
    if (hasChanges && !window.confirm('Discard unsaved requisition details?')) return;
    setShowAdd(false);
    setLines([{ selection: '', quantity: '1', unitPrice: '' }]);
  }

  return (
    <AppShell title="Purchase Requisitions">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Create and track internal purchase requisitions.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Create Purchase Requisition
          </button>
        </div>

        {showAdd && (
          <form onSubmit={(event) => { event.preventDefault(); void handleCreate(true); }} className="ex-card p-5 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-xs font-medium">Branch <span className="text-red-600">*</span>
              <select aria-label="Branch" value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></label>
              <label className="text-xs font-medium">Department <span className="text-red-600">*</span>
              <select aria-label="Department" value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select></label>
              <label className="text-xs font-medium">Required Date <span className="text-red-600">*</span>
              <input type="date" value={form.requiredByDate} onChange={(e) => setForm({ ...form, requiredByDate: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required /></label>
              <label className="text-xs font-medium sm:col-span-2">Purpose / Business Justification <span className="text-red-600">*</span>
              <input value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" minLength={2} required /></label>
              <label className="text-xs font-medium">Priority
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
                <option value="LOW">Low</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select></label>
            </div>

            <div className="space-y-3">
              {lines.map((line, index) => {
                const selected = stockableOptions.find((option) => option.key === line.selection);
                return (
                  <div key={index} className="grid sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] gap-3 items-end rounded-lg border border-[#E4E0D6] p-3">
                    <StockableProductSelect
                      label={`Product / SKU / Variant ${index + 1}`}
                      options={stockableOptions}
                      value={line.selection}
                      priceMode="purchase"
                      disabledKeys={lines.filter((_, i) => i !== index).map((other) => other.selection)}
                      className="text-xs font-medium"
                      onChange={(selection) => {
                        const option = stockableOptions.find((item) => item.key === selection);
                        setLines(lines.map((item, i) => i === index ? {
                          ...item,
                          selection,
                          unitPrice: option?.purchasePricePaise !== undefined ? (option.purchasePricePaise / 100).toFixed(2) : '',
                        } : item));
                      }}
                    />
                    <label className="text-xs font-medium">Quantity <span className="text-red-600">*</span>
                      <input type="number" min="0.0001" step={selected?.allowsFractionalQuantity ? '0.0001' : '1'} value={line.quantity} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
                      {selected && <span className="text-[11px] text-[#64748B]">Unit: {selected.unitSymbol}</span>}
                    </label>
                    <label className="text-xs font-medium">Estimated Unit Price (INR) <span className="text-red-600">*</span>
                      <input type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, unitPrice: event.target.value } : item))} className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
                      <span className="text-[11px] text-[#64748B]">Estimated cost; supplier price is finalized on the PO.</span>
                    </label>
                    <div className="flex items-center justify-between gap-3 sm:block">
                      <div className="text-xs font-medium">Estimated Line Amount</div>
                      <div className="text-sm font-semibold">{formatINR(selectedLineTotals[index])}</div>
                      <button type="button" aria-label={`Remove item ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, i) => i !== index))} className="mt-1 text-xs text-[#991B1B] disabled:opacity-40">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="flex flex-wrap justify-between items-center gap-3">
                <button type="button" onClick={() => setLines([...lines, { selection: '', quantity: '1', unitPrice: '' }])} className="px-3 py-2 text-sm rounded-lg border border-[#E4E0D6] inline-flex items-center gap-1">
                  <Plus className="h-4 w-4" /> Add Item
                </button>
                <div className="font-semibold">Estimated Requisition Total: {formatINR(estimatedTotalPaise)}</div>
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void handleCreate(false)} disabled={savingAction !== null} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6] inline-flex items-center gap-2">
                {savingAction === 'draft' && <Loader2 className="h-4 w-4 animate-spin" />}
                {savingAction === 'draft' ? 'Saving Draft...' : 'Save Draft'}
              </button>
              <button type="submit" disabled={savingAction !== null} className="ex-btn-emerald px-4 py-2 text-sm font-medium inline-flex items-center gap-2">
                {savingAction === 'submit' && <Loader2 className="h-4 w-4 animate-spin" />}
                {savingAction === 'submit' ? 'Submitting for Approval...' : 'Submit for Approval'}
              </button>
              <button type="button" onClick={cancelForm} disabled={savingAction !== null} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Requisition #</th>
                <th className="p-3">Date</th>
                <th className="p-3">Department</th>
                <th className="p-3">Purpose</th>
                <th className="p-3">Estimated Amount</th>
                <th className="p-3">Priority</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading purchase requisitions...</td></tr>
              ) : (data?.items ?? []).length === 0 ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No purchase requisitions available.</td></tr>
              ) : (
                (data?.items ?? []).map((pr) => (
                <tr key={pr.id}>
                  <td className="p-3 font-medium">
                    <button onClick={() => { setSelectedRequisitionId(pr.id); router.push(`/procurement/requisitions?requisitionId=${pr.id}`); }} className="text-[#24465F] hover:underline">
                      {pr.requisitionNumber}
                    </button>
                  </td>
                  <td className="p-3">{new Date(pr.requestDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                  <td className="p-3">{pr.department?.name}</td>
                  <td className="p-3">{pr.purpose}</td>
                  <td className="p-3">{formatINR(pr.estimatedTotalPaise)}</td>
                  <td className="p-3">{pr.priority}</td>
                  <td className="p-3"><StatusPill status={pr.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {pr.status === 'DRAFT' && (
                      <button disabled={submittingId !== null} onClick={() => submitDraft(pr.id)} className="text-[#24465F] hover:underline disabled:opacity-50">
                        {submittingId === pr.id ? 'Submitting...' : 'Submit'}
                      </button>
                    )}
                    {pr.status === 'APPROVED' && (
                      <button
                        onClick={() => router.push(`/procurement/purchase-orders/new?requisitionId=${pr.id}`)}
                        className="text-[#287D64] font-semibold hover:underline"
                      >
                        Convert to PO
                      </button>
                    )}
                  </td>
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {selectedRequisitionId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="requisition-detail-title" className="ex-card w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="requisition-detail-title" className="text-lg font-semibold">Purchase Requisition Details</h2>
                {requisitionDetail && <p className="text-sm text-[#64748B]">{requisitionDetail.requisitionNumber}</p>}
              </div>
              <button onClick={() => { setSelectedRequisitionId(null); router.replace('/procurement/requisitions'); }} className="px-3 py-1.5 rounded border border-[#E4E0D6] text-sm">Close</button>
            </div>
            {isDetailLoading ? (
              <p className="py-8 text-center text-sm text-[#64748B]">Loading requisition details...</p>
            ) : isDetailError || !requisitionDetail ? (
              <p className="py-8 text-center text-sm text-[#991B1B]">
                Unable to load requisition details. <button onClick={() => refetchDetail()} className="underline">Retry</button>
              </p>
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <div><span className="text-xs text-[#64748B]">Branch</span><div className="font-medium">{requisitionDetail.branch.name}</div></div>
                  <div><span className="text-xs text-[#64748B]">Department</span><div className="font-medium">{requisitionDetail.department.name}</div></div>
                  <div><span className="text-xs text-[#64748B]">Requested Date</span><div className="font-medium">{new Date(requisitionDetail.requestDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</div></div>
                  <div><span className="text-xs text-[#64748B]">Required Date</span><div className="font-medium">{new Date(requisitionDetail.requiredByDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</div></div>
                  <div><span className="text-xs text-[#64748B]">Priority / Status</span><div className="font-medium">{requisitionDetail.priority} / {requisitionDetail.status}</div></div>
                  <div><span className="text-xs text-[#64748B]">Estimated Total</span><div className="font-medium">{formatINR(requisitionDetail.estimatedTotalPaise)}</div></div>
                  <div className="sm:col-span-2"><span className="text-xs text-[#64748B]">Purpose</span><div className="font-medium">{requisitionDetail.purpose}</div></div>
                </div>
                <div className="space-y-2">
                  <h3 className="font-semibold">Items</h3>
                  {requisitionDetail.lines.map((line, index) => (
                    <div key={`${line.skuSnapshot}-${index}`} className="rounded border border-[#E4E0D6] p-3 text-sm">
                      <div className="flex flex-wrap justify-between gap-2">
                        <div>
                          <div className="font-medium">{line.product.name}{line.variant ? ` · ${line.variant.variantName}` : ''}</div>
                          <div className="text-xs text-[#64748B]">{line.skuSnapshot}</div>
                        </div>
                        <div className="text-right">
                          <div>{line.quantity} {line.unitSymbolSnapshot} × {formatINR(line.estimatedUnitPricePaise)}</div>
                          <div className="font-semibold">{formatINR(line.estimatedLineTotalPaise)}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
