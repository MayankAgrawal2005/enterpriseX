'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface UnitItem {
  id: string;
  symbol: string;
  name: string;
  allowsFractionalQuantity: boolean;
  status: string;
}

export default function UnitsPage() {
  const qc = useQueryClient();
  const { data: items = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.units,
    queryFn: () => apiFetch<UnitItem[]>('/admin/units'),
  });

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<UnitItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ symbol: '', name: '', allowsFractionalQuantity: false });

  function openCreate() {
    setEditing(null);
    setForm({ symbol: '', name: '', allowsFractionalQuantity: false });
    setShowForm(true);
  }

  function openEdit(u: UnitItem) {
    setEditing(u);
    setForm({ symbol: u.symbol, name: u.name, allowsFractionalQuantity: u.allowsFractionalQuantity });
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/admin/units/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        toast.success('Unit of measure updated.');
      } else {
        await apiFetch('/admin/units', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        toast.success('Unit of measure created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.units });
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save unit.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(u: UnitItem) {
    try {
      await apiFetch(`/admin/units/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.units });
      toast.success(u.status === 'ACTIVE' ? 'Unit deactivated.' : 'Unit activated.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update unit status.');
    }
  }

  async function remove(u: UnitItem) {
    if (!window.confirm(`Delete unit "${u.symbol} — ${u.name}"?`)) return;
    try {
      await apiFetch(`/admin/units/${u.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.units });
      toast.success('Unit deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete unit.');
    }
  }

  return (
    <AppShell title="Units of Measure">
      <div className="space-y-4 max-w-4xl">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage measurement units and whether fractional quantities are permitted.</p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Unit
          </button>
        </div>

        {showForm && (
          <form onSubmit={save} className="ex-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#202C36]">{editing ? `Edit Unit — ${editing.symbol}` : 'New Unit of Measure'}</h2>
            <div className="grid sm:grid-cols-3 gap-3 items-center">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Symbol *</label>
                <input
                  value={form.symbol}
                  onChange={(e) => setForm({ ...form, symbol: e.target.value.toUpperCase() })}
                  placeholder="PCS"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Name *</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Pieces"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <label className="flex items-center gap-2 text-sm pt-5">
                <input
                  type="checkbox"
                  checked={form.allowsFractionalQuantity}
                  onChange={(e) => setForm({ ...form, allowsFractionalQuantity: e.target.checked })}
                />
                Allow Fractional Quantities
              </label>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 text-sm font-medium disabled:opacity-50">
                {saving ? 'Saving Unit...' : editing ? 'Update Unit' : 'Save Unit'}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Symbol</th>
                <th className="p-3">Name</th>
                <th className="p-3">Fractional Allowed</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">Loading units of measure...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No units of measure available.</td></tr>
              ) : (
                items.map((u) => (
                  <tr key={u.id}>
                    <td className="p-3 font-medium">{u.symbol}</td>
                    <td className="p-3">{u.name}</td>
                    <td className="p-3">{u.allowsFractionalQuantity ? 'Yes' : 'No'}</td>
                    <td className="p-3"><StatusPill status={u.status} /></td>
                    <td className="p-3 space-x-3 text-xs">
                      <button onClick={() => openEdit(u)} className="text-[#24465F] font-semibold hover:underline">Edit</button>
                      <button onClick={() => toggleStatus(u)} className="text-[#287D64] font-semibold hover:underline">
                        {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => remove(u)} className="text-red-700 hover:underline">Delete</button>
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
