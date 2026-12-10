'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ORG_ASSIGNABLE_ROLES, PaginatedResult, ROLE_DISPLAY_NAMES, UserRole } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface StaffItem {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  role: UserRole;
  accountStatus: string;
  invitationStatus: string;
  lastLoginAt: string | null;
  primaryBranch?: { name: string };
  primaryDepartment?: { name: string };
}

export default function StaffManagementPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    employeeCode: '',
    role: 'PROCUREMENT_OFFICER' as UserRole,
    primaryBranchId: '',
    primaryDepartmentId: '',
    sendInvitationEmail: true,
  });

  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.staff, search],
    queryFn: () => apiFetch<PaginatedResult<StaffItem>>(`/admin/staff?search=${encodeURIComponent(search)}`),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/departments'),
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ invitationDelivery: { status: string; error?: string } }>('/admin/staff', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      if (res.invitationDelivery?.status === 'FAILED') {
        toast.warning('Staff created, but invitation delivery failed. You can retry.');
      } else {
        toast.success('Staff member created successfully.');
      }
      setShowAdd(false);
      setForm({ fullName: '', email: '', phone: '', employeeCode: '', role: 'PROCUREMENT_OFFICER', primaryBranchId: '', primaryDepartmentId: '', sendInvitationEmail: true });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create staff.');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleStatus(id: string, currentlyActive: boolean) {
    try {
      await apiFetch(`/admin/staff/${id}/${currentlyActive ? 'deactivate' : 'activate'}`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.staff });
      toast.success(currentlyActive ? 'Staff deactivated.' : 'Staff activated.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Action failed.');
    }
  }

  return (
    <AppShell title="Staff Management">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or code..."
            className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72"
          />
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Staff
          </button>
        </div>

        {showAdd && (
          <form onSubmit={handleCreate} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Full Name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="email" placeholder="Email Address" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Employee Code (auto-generated if blank)" value={form.employeeCode} onChange={(e) => setForm({ ...form, employeeCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
              {ORG_ASSIGNABLE_ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_DISPLAY_NAMES[r]}</option>
              ))}
            </select>
            <select value={form.primaryBranchId} onChange={(e) => setForm({ ...form, primaryBranchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Primary Branch</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <select value={form.primaryDepartmentId} onChange={(e) => setForm({ ...form, primaryDepartmentId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Primary Department</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <label className="flex items-center gap-2 text-xs sm:col-span-3">
              <input type="checkbox" checked={form.sendInvitationEmail} onChange={(e) => setForm({ ...form, sendInvitationEmail: e.target.checked })} />
              Send Invitation Email
            </label>
            <div className="sm:col-span-3 flex gap-2">
              <button disabled={submitting} type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium">
                {submitting ? 'Sending invitation...' : 'Create Staff'}
              </button>
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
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
                <th className="p-3">Branch</th>
                <th className="p-3">Department</th>
                <th className="p-3">Account</th>
                <th className="p-3">Invitation</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((u) => (
                <tr key={u.id}>
                  <td className="p-3 font-medium">{u.employeeCode}</td>
                  <td className="p-3">{u.fullName}</td>
                  <td className="p-3">{u.email}</td>
                  <td className="p-3">{ROLE_DISPLAY_NAMES[u.role]}</td>
                  <td className="p-3">{u.primaryBranch?.name || '-'}</td>
                  <td className="p-3">{u.primaryDepartment?.name || '-'}</td>
                  <td className="p-3"><StatusPill status={u.accountStatus} /></td>
                  <td className="p-3"><StatusPill status={u.invitationStatus} /></td>
                  <td className="p-3">
                    <button
                      onClick={() => toggleStatus(u.id, u.accountStatus === 'ACTIVE')}
                      className="text-xs font-medium text-[#24465F] hover:underline"
                    >
                      {u.accountStatus === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                    </button>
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
