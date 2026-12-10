'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Loader2, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  branchId: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  contactNumber?: string | null;
  status: string;
  branch?: { id: string; name: string };
}

export default function WarehousesPage() {
  const qc = useQueryClient();
  const { data: warehouses = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.warehouses,
    queryFn: () => apiFetch<WarehouseRow[]>('/admin/warehouses'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string; code: string }>>('/admin/branches'),
  });
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<WarehouseRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', branchId: '', address: '', city: '', state: '', pinCode: '', contactNumber: '' });

  function openCreate() {
    setEditing(null);
    setShowForm(!showForm);
    setForm({ code: '', name: '', branchId: branches[0]?.id || '', address: '', city: '', state: '', pinCode: '', contactNumber: '' });
  }

  function openEdit(w: WarehouseRow) {
    setEditing(w);
    setShowForm(true);
    setForm({
      code: w.code,
      name: w.name,
      branchId: w.branchId || w.branch?.id || '',
      address: w.address || '',
      city: w.city,
      state: w.state,
      pinCode: w.pinCode || '',
      contactNumber: w.contactNumber || '',
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/admin/warehouses/${editing.id}`, { method: 'PATCH', body: JSON.stringify(form) });
        toast.success('Warehouse updated.');
      } else {
        await apiFetch('/admin/warehouses', { method: 'POST', body: JSON.stringify(form) });
        toast.success('Warehouse created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.warehouses });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save warehouse.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(w: WarehouseRow) {
    const nextStatus = w.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiFetch(`/admin/warehouses/${w.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.warehouses });
      toast.success(`Warehouse ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot change warehouse status.');
    }
  }

  async function deleteWarehouse(w: WarehouseRow) {
    if (!confirm(`Delete unused warehouse ${w.code} — ${w.name}?`)) return;
    try {
      await apiFetch(`/admin/warehouses/${w.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.warehouses });
      toast.success('Warehouse deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete warehouse.');
    }
  }

  return (
    <AppShell title="Warehouses">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage inventory warehouses and storage locations.</p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Warehouse
          </button>
        </div>

        {showForm && (
          <form onSubmit={submit} className="ex-card p-5 grid sm:grid-cols-3 gap-3 text-xs">
            <h3 className="sm:col-span-3 text-sm font-bold text-[#24465F]">{editing ? `Edit Warehouse — ${editing.code}` : 'New Warehouse'}</h3>
            <input placeholder="Code (e.g. WH-003) *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="Warehouse Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required>
              <option value="">Select Branch *</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
            </select>
            <input placeholder="Address *" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="City *" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="State *" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="PIN Code *" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
            <input placeholder="Contact Number (Optional)" value={form.contactNumber} onChange={(e) => setForm({ ...form, contactNumber: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Saving Warehouse...' : editing ? 'Update Warehouse' : 'Save Warehouse'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); setEditing(null); }} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Warehouse Code</th>
                <th className="p-3">Warehouse Name</th>
                <th className="p-3">Branch</th>
                <th className="p-3">Location</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading warehouses...</td></tr>
              ) : warehouses.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No warehouses available.</td></tr>
              ) : (
                warehouses.map((w) => (
                  <tr key={w.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{w.code}</td>
                    <td className="p-3">{w.name}</td>
                    <td className="p-3">{w.branch?.name}</td>
                    <td className="p-3">{w.city}, {w.state}</td>
                    <td className="p-3"><StatusPill status={w.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => openEdit(w)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => toggleStatus(w)} className="inline-flex items-center gap-1 text-[#64748B] hover:underline">
                        <Power className="h-3.5 w-3.5" /> {w.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => deleteWarehouse(w)} className="inline-flex items-center gap-1 text-[#991B1B] hover:underline">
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
