'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Loader2, Mail, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, ORG_ASSIGNABLE_ROLES, PaginatedResult, ROLE_DISPLAY_NAMES, rupeesToPaise, UserRole } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface StaffItem {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  approvalLimitPaise: number | null;
  accountStatus: string;
  invitationStatus: string;
  primaryBranch?: { id: string; name: string } | null;
  primaryDepartment?: { id: string; name: string } | null;
  branchAccess?: Array<{ branchId: string }>;
  departmentAccess?: Array<{ departmentId: string }>;
  warehouseAccess?: Array<{ warehouseId: string }>;
}

export default function StaffManagementPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    employeeCode: '',
    role: 'PROCUREMENT_OFFICER' as UserRole,
    primaryBranchId: '',
    primaryDepartmentId: '',
    branchIds: [] as string[],
    departmentIds: [] as string[],
    warehouseIds: [] as string[],
    approvalLimitInr: '',
    sendInvitationEmail: true,
  });

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.staff, search],
    queryFn: () => apiFetch<PaginatedResult<StaffItem>>(`/admin/staff?search=${encodeURIComponent(search)}`),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/departments'),
  });
  const { data: warehouses = [] } = useQuery({
    queryKey: QUERY_KEYS.warehouses,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/warehouses'),
  });

  function toggleId(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  function openEdit(u: StaffItem) {
    setEditingStaff(u);
    setShowCreate(false);
    setForm({
      fullName: u.fullName,
      email: u.email,
      phone: u.phone || '',
      employeeCode: u.employeeCode,
      role: u.role,
      primaryBranchId: u.primaryBranch?.id || '',
      primaryDepartmentId: u.primaryDepartment?.id || '',
      branchIds: u.branchAccess?.map((b) => b.branchId) || [],
      departmentIds: u.departmentAccess?.map((d) => d.departmentId) || [],
      warehouseIds: u.warehouseAccess?.map((w) => w.warehouseId) || [],
      approvalLimitInr: u.approvalLimitPaise !== null ? String(u.approvalLimitPaise / 100) : '',
      sendInvitationEmail: false,
    });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ invitationDelivery?: { status: string } }>('/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: form.fullName,
          email: form.email,
          phone: form.phone || undefined,
          employeeCode: form.employeeCode || undefined,
          role: form.role,
          primaryBranchId: form.primaryBranchId,
          primaryDepartmentId: form.primaryDepartmentId,
          branchIds: form.branchIds,
          departmentIds: form.departmentIds,
          warehouseIds: form.warehouseIds,
          approvalLimitPaise: form.approvalLimitInr.trim() ? rupeesToPaise(form.approvalLimitInr) : null,
          sendInvitationEmail: form.sendInvitationEmail,
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      if (res.invitationDelivery?.status === 'FAILED') {
        toast.warning('Staff created, but invitation delivery failed. You can retry.');
      } else {
        toast.success('Staff member created successfully.');
      }
      setShowCreate(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create staff.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    setSaving(true);
    try {
      await apiFetch(`/admin/staff/${editingStaff.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: form.fullName,
          phone: form.phone || null,
          role: form.role,
          primaryBranchId: form.primaryBranchId || undefined,
          primaryDepartmentId: form.primaryDepartmentId || undefined,
          branchIds: form.branchIds,
          departmentIds: form.departmentIds,
          warehouseIds: form.warehouseIds,
          approvalLimitPaise: form.approvalLimitInr.trim() ? rupeesToPaise(form.approvalLimitInr) : null,
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      toast.success('Staff record and scope updated.');
      setEditingStaff(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update staff.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(u: StaffItem) {
    try {
      const action = u.accountStatus === 'ACTIVE' ? 'deactivate' : 'activate';
      await apiFetch(`/admin/staff/${u.id}/${action}`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      toast.success(`Staff account ${action}d.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Action failed.');
    }
  }

  async function resendInvite(id: string) {
    try {
      await apiFetch(`/admin/staff/${id}/resend-invitation`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      toast.success('Invitation processed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to resend invitation.');
    }
  }

  async function deleteStaff(u: StaffItem) {
    if (!confirm(`Delete unused staff account ${u.fullName} (${u.employeeCode})?`)) return;
    try {
      await apiFetch(`/admin/staff/${u.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      toast.success('Staff member deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete staff member.');
    }
  }

  return (
    <AppShell title="Staff Management">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search staff by name, code, or email..."
            className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72"
          />
          <button
            onClick={() => {
              setEditingStaff(null);
              setShowCreate(!showCreate);
              setForm({
                fullName: '', email: '', phone: '', employeeCode: '',
                role: 'PROCUREMENT_OFFICER', primaryBranchId: branches[0]?.id || '',
                primaryDepartmentId: departments[0]?.id || '', branchIds: [], departmentIds: [],
                warehouseIds: [], approvalLimitInr: '', sendInvitationEmail: true,
              });
            }}
            className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" /> Add Staff
          </button>
        </div>

        {(showCreate || editingStaff) && (
          <form onSubmit={editingStaff ? handleUpdate : handleCreate} className="ex-card p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-[#24465F]">
              {editingStaff ? `Edit Staff — ${editingStaff.fullName} (${editingStaff.employeeCode})` : 'Add New Staff Member'}
            </h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium mb-1">Full Name *</label>
                <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Email Address *</label>
                <input type="email" required disabled={Boolean(editingStaff)} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] disabled:bg-[#EFEADF]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Phone Number</label>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Employee Code</label>
                <input disabled={Boolean(editingStaff)} placeholder="Auto-generated if blank" value={form.employeeCode} onChange={(e) => setForm({ ...form, employeeCode: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] disabled:bg-[#EFEADF]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Role *</label>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                  {ORG_ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>{ROLE_DISPLAY_NAMES[r]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Approval Limit (INR, blank = Unlimited)</label>
                <input type="number" min="0" placeholder="e.g. 500000" value={form.approvalLimitInr} onChange={(e) => setForm({ ...form, approvalLimitInr: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Primary Branch *</label>
                <select required value={form.primaryBranchId} onChange={(e) => setForm({ ...form, primaryBranchId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                  <option value="">Select Primary Branch</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Primary Department *</label>
                <select required value={form.primaryDepartmentId} onChange={(e) => setForm({ ...form, primaryDepartmentId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                  <option value="">Select Primary Department</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
              <div>
                <div className="font-semibold text-[#24465F] mb-1.5">Authorized Branches</div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {branches.map((b) => (
                    <label key={b.id} className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={form.branchIds.includes(b.id) || form.primaryBranchId === b.id} onChange={() => setForm({ ...form, branchIds: toggleId(form.branchIds, b.id) })} />
                      <span>{b.code} — {b.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#24465F] mb-1.5">Authorized Departments (Manager Scope)</div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={form.departmentIds.includes(d.id) || form.primaryDepartmentId === d.id} onChange={() => setForm({ ...form, departmentIds: toggleId(form.departmentIds, d.id) })} />
                      <span>{d.code} — {d.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#24465F] mb-1.5">Assigned Warehouses</div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {warehouses.map((w) => (
                    <label key={w.id} className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={form.warehouseIds.includes(w.id)} onChange={() => setForm({ ...form, warehouseIds: toggleId(form.warehouseIds, w.id) })} />
                      <span>{w.code} — {w.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {!editingStaff && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={form.sendInvitationEmail} onChange={(e) => setForm({ ...form, sendInvitationEmail: e.target.checked })} />
                <span>Send Invitation Email</span>
              </label>
            )}

            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Saving...' : editingStaff ? 'Update Staff' : 'Save & Send Invite'}
              </button>
              <button type="button" onClick={() => { setShowCreate(false); setEditingStaff(null); }} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Employee Code</th>
                <th className="p-3">Full Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Role</th>
                <th className="p-3">Branch / Dept</th>
                <th className="p-3">Approval Limit</th>
                <th className="p-3">Account</th>
                <th className="p-3">Invitation</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={9} className="p-6 text-center text-[#64748B]">Loading staff...</td></tr>
              ) : !(data?.items ?? []).length ? (
                <tr><td colSpan={9} className="p-6 text-center text-[#64748B]">No staff members found.</td></tr>
              ) : (
                (data?.items ?? []).map((u) => (
                  <tr key={u.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{u.employeeCode}</td>
                    <td className="p-3">{u.fullName}</td>
                    <td className="p-3 text-xs text-[#64748B]">{u.email}</td>
                    <td className="p-3 text-xs">{ROLE_DISPLAY_NAMES[u.role]}</td>
                    <td className="p-3 text-xs">
                      <div>{u.primaryBranch?.name || 'All'}</div>
                      <div className="text-[#64748B]">{u.primaryDepartment?.name || 'All'} ({u.departmentAccess?.length ?? 0} depts)</div>
                    </td>
                    <td className="p-3 text-xs">{u.approvalLimitPaise !== null ? formatINR(u.approvalLimitPaise) : 'Unlimited'}</td>
                    <td className="p-3"><StatusPill status={u.accountStatus} /></td>
                    <td className="p-3"><StatusPill status={u.invitationStatus} /></td>
                    <td className="p-3 text-right space-x-1.5 whitespace-nowrap text-xs">
                      <button onClick={() => openEdit(u)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      {u.invitationStatus !== 'ACCEPTED' && (
                        <button onClick={() => resendInvite(u.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                          <Mail className="h-3.5 w-3.5" /> Resend
                        </button>
                      )}
                      <button onClick={() => toggleStatus(u)} className="text-[#24465F] hover:underline px-1">
                        {u.accountStatus === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                      {u.role !== 'ERP_ADMIN' && (
                        <button onClick={() => deleteStaff(u)} className="text-[#991B1B] hover:underline px-1">
                          <Trash2 className="h-3.5 w-3.5 inline" />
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
