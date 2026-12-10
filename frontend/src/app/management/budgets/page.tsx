'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface BudgetItem {
  id: string;
  name: string;
  fiscalYear: string;
  category: string;
  allocatedPaise: number;
  committedPaise: number;
  actualPaise: number;
  availablePaise: number;
  utilizationPct: number;
  status: string;
  department: { name: string; code?: string };
  branch?: { name: string };
}

export default function DepartmentBudgetsPage() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    fiscalYear: 'FY 2026-27',
    branchId: '',
    departmentId: '',
    category: 'PROCUREMENT',
    allocatedInr: '',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    description: '',
  });

  const { data: budgets = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.budgets,
    queryFn: () => apiFetch<BudgetItem[]>('/finance/budgets'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/admin/departments'),
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/finance/budgets', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          fiscalYear: form.fiscalYear,
          branchId: form.branchId,
          departmentId: form.departmentId,
          category: form.category,
          allocatedPaise: rupeesToPaise(form.allocatedInr),
          startDate: form.startDate,
          endDate: form.endDate,
          description: form.description || undefined,
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.budgets });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      toast.success('Department budget created.');
      setShowCreate(false);
      setForm({
        name: '', fiscalYear: 'FY 2026-27', branchId: '', departmentId: '',
        category: 'PROCUREMENT', allocatedInr: '', startDate: '2026-04-01', endDate: '2027-03-31', description: '',
      });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create budget.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="Department Budgets">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <p className="text-sm text-[#64748B]">
            Allocate departmental budgets and monitor committed vs actual expenditure.
          </p>
          <button onClick={() => setShowCreate(!showCreate)} className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Create Budget
          </button>
        </div>

        {showCreate && (
          <form onSubmit={handleCreate} className="ex-card p-5 grid sm:grid-cols-3 gap-3 text-xs">
            <input required placeholder="Budget Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <input required placeholder="Financial Year (e.g. FY 2026-27) *" value={form.fiscalYear} onChange={(e) => setForm({ ...form, fiscalYear: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <select required value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
              <option value="">Select Branch *</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
            </select>
            <select required value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
              <option value="">Select Department *</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
            </select>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
              <option value="PROCUREMENT">PROCUREMENT</option>
              <option value="OPERATIONAL">OPERATIONAL</option>
              <option value="CAPITAL">CAPITAL</option>
            </select>
            <input required type="number" min="1" step="0.01" placeholder="Allocated Amount (INR) *" value={form.allocatedInr} onChange={(e) => setForm({ ...form, allocatedInr: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <input required type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <input required type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <input placeholder="Description (Optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Saving Budget...' : 'Save Budget'}
              </button>
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Budget Name</th>
                <th className="p-3">Department</th>
                <th className="p-3">FY</th>
                <th className="p-3">Allocated</th>
                <th className="p-3">Committed</th>
                <th className="p-3">Actual</th>
                <th className="p-3">Available</th>
                <th className="p-3">Utilization</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={9} className="p-6 text-center text-[#64748B]">Loading budgets...</td></tr>
              ) : budgets.length === 0 ? (
                <tr><td colSpan={9} className="p-6 text-center text-[#64748B]">No department budgets available.</td></tr>
              ) : (
                budgets.map((b) => (
                  <tr key={b.id}>
                    <td className="p-3 font-medium">{b.name}</td>
                    <td className="p-3">{b.department.name}</td>
                    <td className="p-3">{b.fiscalYear}</td>
                    <td className="p-3">{formatINR(b.allocatedPaise)}</td>
                    <td className="p-3">{formatINR(b.committedPaise)}</td>
                    <td className="p-3">{formatINR(b.actualPaise)}</td>
                    <td className="p-3 font-semibold text-[#287D64]">{formatINR(b.availablePaise)}</td>
                    <td className="p-3">{b.utilizationPct}%</td>
                    <td className="p-3"><StatusPill status={b.status} /></td>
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
