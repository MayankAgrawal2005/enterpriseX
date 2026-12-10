'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function WarehousesPage() {
  const qc = useQueryClient();
  const { data: warehouses = [] } = useQuery({
    queryKey: QUERY_KEYS.warehouses,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string; city: string; state: string; status: string; branch: { name: string } }>>('/admin/warehouses'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/branches'),
  });
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', branchId: '', address: '', city: '', state: '', pinCode: '' });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/admin/warehouses', { method: 'POST', body: JSON.stringify(form) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.warehouses });
      toast.success('Warehouse created.');
      setShowForm(false);
    } catch {
      toast.error('Failed to create warehouse.');
    }
  }

  return (
    <AppShell title="Warehouses">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage inventory warehouses and storage locations.</p>
          <button onClick={() => setShowForm(!showForm)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Warehouse
          </button>
        </div>

        {showForm && (
          <form onSubmit={submit} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Code (e.g. WH-003)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Warehouse Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Branch</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <input placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="PIN Code" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium sm:col-span-3 w-fit">Save Warehouse</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Code</th>
                <th className="p-3">Name</th>
                <th className="p-3">Branch</th>
                <th className="p-3">Location</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {warehouses.map((w) => (
                <tr key={w.id}>
                  <td className="p-3 font-medium">{w.code}</td>
                  <td className="p-3">{w.name}</td>
                  <td className="p-3">{w.branch?.name}</td>
                  <td className="p-3">{w.city}, {w.state}</td>
                  <td className="p-3"><StatusPill status={w.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
