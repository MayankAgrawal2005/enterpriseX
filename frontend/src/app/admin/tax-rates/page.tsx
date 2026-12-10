'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface TaxRateItem {
  id: string;
  code: string;
  name: string;
  percentage: string;
  taxType: string;
  status: string;
}

export default function TaxRatesPage() {
  const qc = useQueryClient();
  const { data: items = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.taxRates,
    queryFn: () => apiFetch<TaxRateItem[]>('/admin/tax-rates'),
  });

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<TaxRateItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', percentage: '18', taxType: 'GST' });

  function openCreate() {
    setEditing(null);
    setForm({ code: '', name: '', percentage: '18', taxType: 'GST' });
    setShowForm(true);
  }

  function openEdit(t: TaxRateItem) {
    setEditing(t);
    setForm({
      code: t.code,
      name: t.name,
      percentage: String(Number(t.percentage)),
      taxType: t.taxType,
    });
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: form.code,
        name: form.name,
        percentage: Number(form.percentage),
        taxType: form.taxType,
      };
      if (editing) {
        await apiFetch(`/admin/tax-rates/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast.success('Tax rate updated.');
      } else {
        await apiFetch('/admin/tax-rates', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Tax rate created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.taxRates });
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save tax rate.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(t: TaxRateItem) {
    try {
      await apiFetch(`/admin/tax-rates/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: t.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.taxRates });
      toast.success(t.status === 'ACTIVE' ? 'Tax rate deactivated.' : 'Tax rate activated.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update tax rate status.');
    }
  }

  return (
    <AppShell title="Tax Rates">
      <div className="space-y-4 max-w-4xl">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Configure GST and tax slabs applied to products, orders, and invoices.</p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Tax Rate
          </button>
        </div>

        {showForm && (
          <form onSubmit={save} className="ex-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#202C36]">{editing ? `Edit Tax Rate — ${editing.code}` : 'New Tax Rate'}</h2>
            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Code *</label>
                <input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  placeholder="GST12"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Name *</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="GST 12%"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Rate % *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={form.percentage}
                  onChange={(e) => setForm({ ...form, percentage: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Type *</label>
                <select
                  value={form.taxType}
                  onChange={(e) => setForm({ ...form, taxType: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                >
                  <option value="GST">GST</option>
                  <option value="IGST">IGST</option>
                  <option value="CGST">CGST</option>
                  <option value="SGST">SGST</option>
                  <option value="EXEMPT">EXEMPT</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 text-sm font-medium disabled:opacity-50">
                {saving ? 'Saving Tax Rate...' : editing ? 'Update Tax Rate' : 'Save Tax Rate'}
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
                <th className="p-3">Code</th>
                <th className="p-3">Name</th>
                <th className="p-3">Rate %</th>
                <th className="p-3">Type</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading tax rates...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No tax rates available.</td></tr>
              ) : (
                items.map((t) => (
                  <tr key={t.id}>
                    <td className="p-3 font-medium">{t.code}</td>
                    <td className="p-3">{t.name}</td>
                    <td className="p-3">{Number(t.percentage)}%</td>
                    <td className="p-3">{t.taxType}</td>
                    <td className="p-3"><StatusPill status={t.status} /></td>
                    <td className="p-3 space-x-3 text-xs">
                      <button onClick={() => openEdit(t)} className="text-[#24465F] font-semibold hover:underline">Edit</button>
                      <button onClick={() => toggleStatus(t)} className="text-[#287D64] font-semibold hover:underline">
                        {t.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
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
