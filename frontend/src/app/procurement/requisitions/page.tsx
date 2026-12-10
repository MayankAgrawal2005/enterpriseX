'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface RequisitionItem {
  id: string;
  requisitionNumber: string;
  requestDate: string;
  purpose: string;
  priority: string;
  estimatedTotalPaise: number;
  status: string;
  department: { name: string };
  lines: Array<{ productId: string; quantity: string; estimatedUnitPricePaise: number }>;
}

export default function PurchaseRequisitionsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    branchId: '',
    departmentId: '',
    requiredByDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    purpose: '',
    priority: 'NORMAL',
    productId: '',
    quantity: '1',
    unitPrice: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.requisitions,
    queryFn: () => apiFetch<PaginatedResult<RequisitionItem>>('/procurement/purchase-requisitions'),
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
    queryFn: () => apiFetch<PaginatedResult<{ id: string; sku: string; name: string; purchasePricePaise?: number }>>('/master/products?activeOnly=true&pageSize=50'),
  });

  async function handleCreate(submitForApproval: boolean) {
    try {
      await apiFetch('/procurement/purchase-requisitions', {
        method: 'POST',
        body: JSON.stringify({
          branchId: form.branchId,
          departmentId: form.departmentId,
          requiredByDate: form.requiredByDate,
          purpose: form.purpose,
          priority: form.priority,
          submitForApproval,
          lines: [
            {
              productId: form.productId,
              quantity: Number(form.quantity),
              estimatedUnitPricePaise: rupeesToPaise(form.unitPrice),
            },
          ],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      toast.success(submitForApproval ? 'Requisition submitted for approval.' : 'Draft saved.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create requisition.');
    }
  }

  async function submitDraft(id: string) {
    try {
      await apiFetch(`/procurement/purchase-requisitions/${id}/submit`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      toast.success('Submitted for approval.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Submit failed.');
    }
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
          <div className="ex-card p-5 space-y-4">
            <div className="grid sm:grid-cols-3 gap-3">
              <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
                <option value="">Select Department</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <input type="date" value={form.requiredByDate} onChange={(e) => setForm({ ...form, requiredByDate: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
              <input placeholder="Purpose" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm sm:col-span-2" required />
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
                <option value="LOW">Low</option>
                <option value="NORMAL">Normal</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
              <select
                value={form.productId}
                onChange={(e) => {
                  const prod = productsData?.items.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    productId: e.target.value,
                    unitPrice: prod?.purchasePricePaise ? String(prod.purchasePricePaise / 100) : form.unitPrice,
                  });
                }}
                className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                required
              >
                <option value="">Select Product</option>
                {(productsData?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>)}
              </select>
              <input type="number" placeholder="Quantity" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
              <input type="number" placeholder="Est. Unit Price (INR)" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
            </div>
            <div className="flex gap-2">
              <button onClick={() => handleCreate(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Save Draft</button>
              <button onClick={() => handleCreate(true)} className="ex-btn-emerald px-4 py-2 text-sm font-medium">Submit for Approval</button>
            </div>
          </div>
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
                  <td className="p-3 font-medium">{pr.requisitionNumber}</td>
                  <td className="p-3">{new Date(pr.requestDate).toLocaleDateString()}</td>
                  <td className="p-3">{pr.department?.name}</td>
                  <td className="p-3">{pr.purpose}</td>
                  <td className="p-3">{formatINR(pr.estimatedTotalPaise)}</td>
                  <td className="p-3">{pr.priority}</td>
                  <td className="p-3"><StatusPill status={pr.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {pr.status === 'DRAFT' && (
                      <button onClick={() => submitDraft(pr.id)} className="text-[#24465F] hover:underline">Submit</button>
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
    </AppShell>
  );
}
