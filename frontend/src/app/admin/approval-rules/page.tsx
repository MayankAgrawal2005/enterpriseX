'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Edit2, Loader2, Plus, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, ORG_ASSIGNABLE_ROLES, ROLE_DISPLAY_NAMES, rupeesToPaise, UserRole } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface ApprovalRuleRow {
  id: string;
  name: string;
  transactionType: string;
  branchId: string | null;
  departmentId: string | null;
  minAmountPaise: number;
  maxAmountPaise: number | null;
  isActive: boolean;
  description: string | null;
  branch?: { id: string; name: string; code: string } | null;
  department?: { id: string; name: string; code: string } | null;
  steps: Array<{
    id: string;
    sequence: number;
    approverRole: UserRole;
    specificUserId: string | null;
    requiredApprovals: number;
    specificUser?: { id: string; fullName: string; email: string } | null;
  }>;
}

const TX_TYPES = [
  'PURCHASE_REQUISITION',
  'PURCHASE_ORDER',
  'SALES_ORDER',
  'VENDOR_PAYMENT',
  'MANUAL_JOURNAL',
  'STOCK_ADJUSTMENT',
  'CREDIT_NOTE',
  'BUDGET_REVISION',
];

export default function ApprovalRulesPage() {
  const qc = useQueryClient();
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    transactionType: 'PURCHASE_ORDER',
    branchId: '',
    departmentId: '',
    minAmountInr: '0',
    maxAmountInr: '',
    approverRole: 'DEPARTMENT_MANAGER' as UserRole,
    specificUserId: '',
    requiredApprovals: '1',
    isActive: true,
    description: '',
  });

  const { data: rules = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.approvalRules,
    queryFn: () => apiFetch<ApprovalRuleRow[]>('/admin/approval-rules'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/departments'),
  });
  const { data: staffData } = useQuery({
    queryKey: [...QUERY_KEYS.staff, 'all-for-rules'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; fullName: string; role: UserRole; accountStatus: string }> }>('/admin/staff?pageSize=50'),
  });

  function openCreate() {
    setModalMode('create');
    setEditingId(null);
    setForm({
      name: '',
      transactionType: 'PURCHASE_ORDER',
      branchId: '',
      departmentId: '',
      minAmountInr: '0',
      maxAmountInr: '',
      approverRole: 'DEPARTMENT_MANAGER',
      specificUserId: '',
      requiredApprovals: '1',
      isActive: true,
      description: '',
    });
  }

  function openEdit(r: ApprovalRuleRow) {
    const step = r.steps[0];
    setModalMode('edit');
    setEditingId(r.id);
    setForm({
      name: r.name,
      transactionType: r.transactionType,
      branchId: r.branchId || '',
      departmentId: r.departmentId || '',
      minAmountInr: String(r.minAmountPaise / 100),
      maxAmountInr: r.maxAmountPaise !== null ? String(r.maxAmountPaise / 100) : '',
      approverRole: step?.approverRole || 'DEPARTMENT_MANAGER',
      specificUserId: step?.specificUserId || '',
      requiredApprovals: String(step?.requiredApprovals ?? 1),
      isActive: r.isActive,
      description: r.description || '',
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        ...(modalMode === 'create' ? { transactionType: form.transactionType } : {}),
        branchId: form.branchId || null,
        departmentId: form.departmentId || null,
        minAmountPaise: rupeesToPaise(form.minAmountInr || '0'),
        maxAmountPaise: form.maxAmountInr.trim() ? rupeesToPaise(form.maxAmountInr) : null,
        approverRole: form.approverRole,
        specificUserId: form.specificUserId || null,
        requiredApprovals: Number(form.requiredApprovals || 1),
        isActive: form.isActive,
        description: form.description || null,
      };
      if (modalMode === 'create') {
        await apiFetch('/admin/approval-rules', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Approval rule created.');
      } else if (editingId) {
        await apiFetch(`/admin/approval-rules/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) });
        toast.success('Approval rule updated.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvalRules });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setModalMode(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save approval rule.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleRule(r: ApprovalRuleRow) {
    setBusyId(r.id);
    try {
      await apiFetch(`/admin/approval-rules/${r.id}/${r.isActive ? 'deactivate' : 'activate'}`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvalRules });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      toast.success(r.isActive ? 'Approval rule deactivated.' : 'Approval rule activated.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update rule status.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRule(r: ApprovalRuleRow) {
    if (!confirm(`Delete inactive rule "${r.name}"?`)) return;
    setBusyId(r.id);
    try {
      await apiFetch(`/admin/approval-rules/${r.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvalRules });
      toast.success('Approval rule deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to delete rule.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell title="Approval Rules">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <p className="text-sm text-[#64748B]">
            Configure amount thresholds, branch/department scopes, and eligible approvers for protected transactions.
          </p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Add Rule
          </button>
        </div>

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Rule Name</th>
                <th className="p-3">Transaction Type</th>
                <th className="p-3">Scope (Branch / Dept)</th>
                <th className="p-3">Threshold Range</th>
                <th className="p-3">Approver</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">Loading approval rules...</td></tr>
              ) : rules.length === 0 ? (
                <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">No approval rules configured.</td></tr>
              ) : (
                rules.map((r) => {
                  const step = r.steps[0];
                  return (
                    <tr key={r.id} className="hover:bg-[#F7F4EB]/60">
                      <td className="p-3 font-medium">
                        <div>{r.name}</div>
                        {r.description && <div className="text-xs text-[#64748B]">{r.description}</div>}
                      </td>
                      <td className="p-3 text-xs font-medium">{r.transactionType.replace(/_/g, ' ')}</td>
                      <td className="p-3 text-xs">
                        <div>Branch: {r.branch ? `${r.branch.code} (${r.branch.name})` : 'All Branches'}</div>
                        <div className="text-[#64748B]">Dept: {r.department ? `${r.department.code} (${r.department.name})` : 'All Departments'}</div>
                      </td>
                      <td className="p-3 text-xs">
                        {formatINR(r.minAmountPaise)} – {r.maxAmountPaise !== null ? formatINR(r.maxAmountPaise) : 'Unlimited'}
                      </td>
                      <td className="p-3 text-xs">
                        <div>{step ? ROLE_DISPLAY_NAMES[step.approverRole] : '—'}</div>
                        {step?.specificUser && <div className="text-[#287D64] font-medium">User: {step.specificUser.fullName}</div>}
                      </td>
                      <td className="p-3"><StatusPill status={r.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap text-xs">
                        <button onClick={() => openEdit(r)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                          <Edit2 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          disabled={busyId === r.id}
                          onClick={() => toggleRule(r)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-medium ${
                            r.isActive ? 'bg-[#FEF3C7] text-[#92400E]' : 'bg-[#E4F1E9] text-[#287D64]'
                          }`}
                        >
                          {r.isActive ? <Power className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                          {r.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        {!r.isActive && (
                          <button
                            disabled={busyId === r.id}
                            onClick={() => deleteRule(r)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#FEE2E2] text-[#991B1B]"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {modalMode && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleSave} className="ex-card p-6 max-w-xl w-full space-y-4 text-xs max-h-[90vh] overflow-y-auto">
              <h3 className="text-base font-bold text-[#24465F]">
                {modalMode === 'create' ? 'Add Approval Rule' : 'Configure Approval Rule'}
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Rule Name *</label>
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Transaction Type *</label>
                  <select
                    disabled={modalMode === 'edit'}
                    value={form.transactionType}
                    onChange={(e) => setForm({ ...form, transactionType: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] disabled:bg-[#EFEADF]"
                  >
                    {TX_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Approver Role *</label>
                  <select value={form.approverRole} onChange={(e) => setForm({ ...form, approverRole: e.target.value as UserRole })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                    {ORG_ASSIGNABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_DISPLAY_NAMES[r]}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Branch Scope (Optional)</label>
                  <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                    <option value="">All Branches</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Department Scope (Optional)</label>
                  <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                    <option value="">All Departments</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Minimum Amount (INR) *</label>
                  <input type="number" min="0" required value={form.minAmountInr} onChange={(e) => setForm({ ...form, minAmountInr: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Maximum Amount (INR, blank = Unlimited)</label>
                  <input type="number" min="0" value={form.maxAmountInr} onChange={(e) => setForm({ ...form, maxAmountInr: e.target.value })} placeholder="Unlimited" className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                </div>
                <div>
                  <label className="block font-medium mb-1">Specific Approver (Optional)</label>
                  <select value={form.specificUserId} onChange={(e) => setForm({ ...form, specificUserId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                    <option value="">Any active user with role</option>
                    {(staffData?.items ?? [])
                      .filter((u) => u.accountStatus === 'ACTIVE')
                      .map((u) => (
                        <option key={u.id} value={u.id}>{u.fullName} ({ROLE_DISPLAY_NAMES[u.role]})</option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Required Approvals *</label>
                  <input type="number" min="1" max="5" required value={form.requiredApprovals} onChange={(e) => setForm({ ...form, requiredApprovals: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Description / Notes</label>
                  <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                </div>
                <label className="sm:col-span-2 flex items-center gap-2 font-medium cursor-pointer">
                  <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                  <span>Rule Active</span>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={saving} onClick={() => setModalMode(null)} className="px-4 py-2 border border-[#E4E0D6] rounded-lg">Cancel</button>
                <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {saving ? 'Saving Rule...' : 'Save Rule'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
