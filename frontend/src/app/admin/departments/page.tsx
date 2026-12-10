'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function DepartmentsPage() {
  const qc = useQueryClient();
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string; status: string; branch: { name: string } }>>('/admin/departments'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; name: string }>>('/admin/branches'),
  });
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', branchId: '' });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/admin/departments', { method: 'POST', body: JSON.stringify(form) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.departments });
      toast.success('Department created.');
      setShowForm(false);
    } catch {
      toast.error('Failed to create department.');
    }
  }

  return (
    <AppShell title="Departments">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage organization departments and cost centers.</p>
          <button onClick={() => setShowForm(!showForm)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Department
          </button>
        </div>

        {showForm && (
          <form onSubmit={submit} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Department Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Branch</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium sm:col-span-3 w-fit">Save</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Code</th>
                <th className="p-3">Department</th>
                <th className="p-3">Branch</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {departments.map((d) => (
                <tr key={d.id}>
                  <td className="p-3 font-medium">{d.code}</td>
                  <td className="p-3">{d.name}</td>
                  <td className="p-3">{d.branch?.name}</td>
                  <td className="p-3"><StatusPill status={d.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
