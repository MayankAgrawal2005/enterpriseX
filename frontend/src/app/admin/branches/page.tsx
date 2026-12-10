'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Loader2, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface Branch {
  id: string;
  code: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  addressLine1: string;
  city: string;
  state: string;
  pinCode: string;
  status: string;
  _count?: { primaryUsers: number };
}

export default function BranchesPage() {
  const qc = useQueryClient();
  const { data: branches = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Branch[]>('/admin/branches'),
  });
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', email: '', phone: '', addressLine1: '', city: '', state: '', pinCode: '' });

  function openCreate() {
    setEditing(null);
    setShowForm(!showForm);
    setForm({ name: '', code: '', email: '', phone: '', addressLine1: '', city: '', state: '', pinCode: '' });
  }

  function openEdit(b: Branch) {
    setEditing(b);
    setShowForm(true);
    setForm({
      name: b.name,
      code: b.code,
      email: b.email || '',
      phone: b.phone || '',
      addressLine1: b.addressLine1 || '',
      city: b.city,
      state: b.state,
      pinCode: b.pinCode || '',
    });
  }

  async function saveBranch(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/admin/branches/${editing.id}`, { method: 'PATCH', body: JSON.stringify(form) });
        toast.success('Branch updated.');
      } else {
        await apiFetch('/admin/branches', { method: 'POST', body: JSON.stringify(form) });
        toast.success('Branch created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.branches });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save branch.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(b: Branch) {
    const nextStatus = b.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiFetch(`/admin/branches/${b.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.branches });
      toast.success(`Branch ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update branch status.');
    }
  }

  async function deleteBranch(b: Branch) {
    if (!confirm(`Delete unused branch ${b.code} — ${b.name}?`)) return;
    try {
      await apiFetch(`/admin/branches/${b.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.branches });
      toast.success('Branch deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete branch.');
    }
  }

  return (
    <AppShell title="Branches">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage organization branches and office locations.</p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Branch
          </button>
        </div>

        {showForm && (
          <form onSubmit={saveBranch} className="ex-card p-5 grid sm:grid-cols-3 gap-3 text-xs">
            <h3 className="sm:col-span-3 text-sm font-bold text-[#24465F]">{editing ? `Edit Branch — ${editing.code}` : 'New Branch'}</h3>
            <input placeholder="Branch Code (e.g. BR-003) *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="Branch Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="Address Line 1 *" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="City *" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="State *" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="PIN Code *" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input type="email" placeholder="Email (Optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <input placeholder="Phone (Optional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Updating Branch...' : editing ? 'Update Branch' : 'Save Branch'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); setEditing(null); }} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Branch Code</th>
                <th className="p-3">Branch Name</th>
                <th className="p-3">City</th>
                <th className="p-3">Staff Count</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading branches...</td></tr>
              ) : branches.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No branches available.</td></tr>
              ) : (
                branches.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{b.code}</td>
                    <td className="p-3">{b.name}</td>
                    <td className="p-3">{b.city}, {b.state}</td>
                    <td className="p-3">{b._count?.primaryUsers ?? 0}</td>
                    <td className="p-3"><StatusPill status={b.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => openEdit(b)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => toggleStatus(b)} className="inline-flex items-center gap-1 text-[#64748B] hover:underline">
                        <Power className="h-3.5 w-3.5" /> {b.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => deleteBranch(b)} className="inline-flex items-center gap-1 text-[#991B1B] hover:underline">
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
