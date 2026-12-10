'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface Branch {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  status: string;
  _count?: { primaryUsers: number };
}

export default function BranchesPage() {
  const qc = useQueryClient();
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Branch[]>('/admin/branches'),
  });
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', addressLine1: '', city: '', state: '', pinCode: '' });

  async function createBranch(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/admin/branches', { method: 'POST', body: JSON.stringify(form) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.branches });
      toast.success('Branch created.');
      setShowForm(false);
      setForm({ name: '', code: '', addressLine1: '', city: '', state: '', pinCode: '' });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create branch.');
    }
  }

  return (
    <AppShell title="Branches">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage organization branches and office locations.</p>
          <button onClick={() => setShowForm(!showForm)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Branch
          </button>
        </div>

        {showForm && (
          <form onSubmit={createBranch} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Branch Code (e.g. BR-003)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Branch Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Address Line 1" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="PIN Code" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium">Save Branch</button>
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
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
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {branches.map((b) => (
                <tr key={b.id}>
                  <td className="p-3 font-medium">{b.code}</td>
                  <td className="p-3">{b.name}</td>
                  <td className="p-3">{b.city}, {b.state}</td>
                  <td className="p-3">{b._count?.primaryUsers ?? 0}</td>
                  <td className="p-3"><StatusPill status={b.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
