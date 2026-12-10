'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Loader2, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface DepartmentRow {
  id: string;
  code: string;
  name: string;
  branchId: string;
  description?: string | null;
  status: string;
  branch?: { id: string; name: string };
}

export default function DepartmentsPage() {
  const qc = useQueryClient();
  const { data: departments = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<DepartmentRow[]>('/admin/departments'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/branches'),
  });
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<DepartmentRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', branchId: '', description: '' });

  function openCreate() {
    setEditing(null);
    setShowForm(!showForm);
    setForm({ name: '', code: '', branchId: branches[0]?.id || '', description: '' });
  }

  function openEdit(d: DepartmentRow) {
    setEditing(d);
    setShowForm(true);
    setForm({
      name: d.name,
      code: d.code,
      branchId: d.branchId || d.branch?.id || '',
      description: d.description || '',
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/admin/departments/${editing.id}`, { method: 'PATCH', body: JSON.stringify(form) });
        toast.success('Department updated.');
      } else {
        await apiFetch('/admin/departments', { method: 'POST', body: JSON.stringify(form) });
        toast.success('Department created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.departments });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save department.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(d: DepartmentRow) {
    const nextStatus = d.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiFetch(`/admin/departments/${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.departments });
      toast.success(`Department ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Status update failed.');
    }
  }

  async function deleteDept(d: DepartmentRow) {
    if (!confirm(`Delete unused department ${d.code} — ${d.name}?`)) return;
    try {
      await apiFetch(`/admin/departments/${d.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.departments });
      toast.success('Department deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete department.');
    }
  }

  return (
    <AppShell title="Departments">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage organization departments and cost centers.</p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Department
          </button>
        </div>

        {showForm && (
          <form onSubmit={submit} className="ex-card p-5 grid sm:grid-cols-3 gap-3 text-xs">
            <h3 className="sm:col-span-3 text-sm font-bold text-[#24465F]">
              {editing ? `Edit Department — ${editing.code}` : 'New Department'}
            </h3>
            <div>
              <label className="block font-medium mb-1">Department Code *</label>
              <input placeholder="e.g. DEPT-PROC" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            </div>
            <div>
              <label className="block font-medium mb-1">Department Name *</label>
              <input placeholder="e.g. Procurement" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            </div>
            <div>
              <label className="block font-medium mb-1">Branch *</label>
              <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" required>
                <option value="">Select Branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="block font-medium mb-1">Description (Optional)</label>
              <input placeholder="Department responsibility notes" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            </div>
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Creating Department...' : editing ? 'Update Department' : 'Save Department'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); setEditing(null); }} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Department Code</th>
                <th className="p-3">Department Name</th>
                <th className="p-3">Branch</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">Loading departments...</td></tr>
              ) : departments.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No departments available.</td></tr>
              ) : (
                departments.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{d.code}</td>
                    <td className="p-3">{d.name}</td>
                    <td className="p-3">{d.branch?.name}</td>
                    <td className="p-3"><StatusPill status={d.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => openEdit(d)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => toggleStatus(d)} className="inline-flex items-center gap-1 text-[#64748B] hover:underline">
                        <Power className="h-3.5 w-3.5" /> {d.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => deleteDept(d)} className="inline-flex items-center gap-1 text-[#991B1B] hover:underline">
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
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
