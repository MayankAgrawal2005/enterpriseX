'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface PeriodItem {
  id: string;
  name: string;
  fiscalYear: string;
  startDate: string;
  endDate: string;
  description?: string | null;
  status: string;
}

function formatPeriodDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export default function FinancialPeriodsPage() {
  const qc = useQueryClient();
  const { data: periods = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.periods,
    queryFn: () => apiFetch<PeriodItem[]>('/finance/periods'),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    fiscalYear: 'FY 2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    description: '',
  });

  async function createPeriod(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/finance/periods', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.periods });
      toast.success('Financial period created.');
      setShowAdd(false);
      setForm({ name: '', fiscalYear: 'FY 2026-27', startDate: '2026-04-01', endDate: '2027-03-31', description: '' });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create financial period.');
    } finally {
      setSaving(false);
    }
  }

  async function closePeriod(p: PeriodItem) {
    if (!window.confirm(`Close financial period "${p.name}"? Transactions cannot be posted into a closed period.`)) return;
    setClosingId(p.id);
    try {
      await apiFetch(`/finance/periods/${p.id}/close`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.periods });
      toast.success('Financial period closed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot close period.');
    } finally {
      setClosingId(null);
    }
  }

  return (
    <AppShell title="Financial Periods">
      <div className="space-y-4 max-w-5xl">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage open accounting periods and enforce period closing controls.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Create Financial Period
          </button>
        </div>

        {showAdd && (
          <form onSubmit={createPeriod} className="ex-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#202C36]">New Financial Period</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Period Name *</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="FY 2026-27 (Apr - Mar)"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Fiscal Year *</label>
                <input
                  value={form.fiscalYear}
                  onChange={(e) => setForm({ ...form, fiscalYear: e.target.value })}
                  placeholder="FY 2026-27"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Start Date *</label>
                <input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">End Date *</label>
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 text-sm font-medium disabled:opacity-50">
                {saving ? 'Creating Period...' : 'Save Period'}
              </button>
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Period</th>
                <th className="p-3">FY</th>
                <th className="p-3">Start</th>
                <th className="p-3">End</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading financial periods...</td></tr>
              ) : periods.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No financial periods configured.</td></tr>
              ) : (
                periods.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 font-medium">{p.name}</td>
                    <td className="p-3">{p.fiscalYear}</td>
                    <td className="p-3">{formatPeriodDate(p.startDate)}</td>
                    <td className="p-3">{formatPeriodDate(p.endDate)}</td>
                    <td className="p-3"><StatusPill status={p.status} /></td>
                    <td className="p-3 text-xs">
                      {p.status === 'OPEN' ? (
                        <button
                          onClick={() => closePeriod(p)}
                          disabled={closingId === p.id}
                          className="text-[#24465F] font-semibold hover:underline disabled:opacity-50"
                        >
                          {closingId === p.id ? 'Closing...' : 'Close Period'}
                        </button>
                      ) : (
                        <span className="text-[#64748B]">Locked</span>
                      )}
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
