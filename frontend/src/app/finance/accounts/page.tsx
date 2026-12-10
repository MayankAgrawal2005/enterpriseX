'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface AccountItem {
  id: string;
  code: string;
  name: string;
  accountType: string;
  normalBalance: string;
  allowManualPosting: boolean;
  isSystem: boolean;
  status: string;
}

export default function ChartOfAccountsPage() {
  const qc = useQueryClient();
  const { data: accounts = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<AccountItem[]>('/finance/accounts'),
  });

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<AccountItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    accountType: 'EXPENSE',
    normalBalance: 'DEBIT',
    allowManualPosting: true,
  });

  function openCreate() {
    setEditing(null);
    setForm({ code: '', name: '', accountType: 'EXPENSE', normalBalance: 'DEBIT', allowManualPosting: true });
    setShowForm(true);
  }

  function openEdit(a: AccountItem) {
    setEditing(a);
    setForm({
      code: a.code,
      name: a.name,
      accountType: a.accountType,
      normalBalance: a.normalBalance,
      allowManualPosting: a.allowManualPosting,
    });
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/finance/accounts/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name,
            allowManualPosting: form.allowManualPosting,
          }),
        });
        toast.success('Account updated.');
      } else {
        await apiFetch('/finance/accounts', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        toast.success('Account created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.accounts });
      setShowForm(false);
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save account.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(a: AccountItem) {
    try {
      await apiFetch(`/finance/accounts/${a.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: a.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.accounts });
      toast.success(a.status === 'ACTIVE' ? 'Account deactivated.' : 'Account activated.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update account.');
    }
  }

  async function remove(a: AccountItem) {
    if (!window.confirm(`Delete custom account "${a.code} — ${a.name}"?`)) return;
    try {
      await apiFetch(`/finance/accounts/${a.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.accounts });
      toast.success('Account deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete account.');
    }
  }

  const filtered = accounts.filter((a) => {
    const q = search.trim().toLowerCase();
    if (q && !a.code.toLowerCase().includes(q) && !a.name.toLowerCase().includes(q)) return false;
    if (typeFilter && a.accountType !== typeFilter) return false;
    return true;
  });

  return (
    <AppShell title="Chart of Accounts">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <p className="text-sm text-[#64748B]">Organization general ledger accounts, control protections, and custom accounts.</p>
          <button onClick={openCreate} className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Add Account
          </button>
        </div>

        <div className="flex flex-wrap gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code or name..."
            className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm min-w-[240px]"
          />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm">
            <option value="">All Types</option>
            <option value="ASSET">Asset</option>
            <option value="LIABILITY">Liability</option>
            <option value="EQUITY">Equity</option>
            <option value="REVENUE">Revenue</option>
            <option value="EXPENSE">Expense</option>
          </select>
        </div>

        {showForm && (
          <form onSubmit={save} className="ex-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#202C36]">{editing ? `Edit Account — ${editing.code}` : 'New Custom Account'}</h2>
            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Account Code *</label>
                <input
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  disabled={Boolean(editing)}
                  placeholder="6200"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm disabled:bg-[#EFEADF]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Account Name *</label>
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Marketing & Promotions"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">Account Type *</label>
                <select
                  value={form.accountType}
                  disabled={Boolean(editing)}
                  onChange={(e) => {
                    const accountType = e.target.value;
                    const normalBalance = ['ASSET', 'EXPENSE'].includes(accountType) ? 'DEBIT' : 'CREDIT';
                    setForm({ ...form, accountType, normalBalance });
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm disabled:bg-[#EFEADF]"
                >
                  <option value="ASSET">Asset</option>
                  <option value="LIABILITY">Liability</option>
                  <option value="EQUITY">Equity</option>
                  <option value="REVENUE">Revenue</option>
                  <option value="EXPENSE">Expense</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm pt-5">
                <input
                  type="checkbox"
                  checked={form.allowManualPosting}
                  onChange={(e) => setForm({ ...form, allowManualPosting: e.target.checked })}
                />
                Allow Manual Posting
              </label>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 text-sm font-medium disabled:opacity-50">
                {saving ? 'Saving Account...' : editing ? 'Update Account' : 'Save Account'}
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
                <th className="p-3">Account Name</th>
                <th className="p-3">Type</th>
                <th className="p-3">Normal Balance</th>
                <th className="p-3">Origin</th>
                <th className="p-3">Manual Posting</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading chart of accounts...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No accounts available.</td></tr>
              ) : (
                filtered.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 font-mono font-medium">{a.code}</td>
                    <td className="p-3">{a.name}</td>
                    <td className="p-3">{a.accountType}</td>
                    <td className="p-3">{a.normalBalance}</td>
                    <td className="p-3 text-xs">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${a.isSystem ? 'bg-[#EFEADF] text-[#24465F]' : 'bg-[#E4F1E9] text-[#287D64]'}`}>
                        {a.isSystem ? 'System' : 'Custom'}
                      </span>
                    </td>
                    <td className="p-3">{a.allowManualPosting ? 'Allowed' : 'Control Only'}</td>
                    <td className="p-3"><StatusPill status={a.status} /></td>
                    <td className="p-3 space-x-3 text-xs">
                      {!a.isSystem ? (
                        <>
                          <button onClick={() => openEdit(a)} className="text-[#24465F] font-semibold hover:underline">Edit</button>
                          <button onClick={() => toggleStatus(a)} className="text-[#287D64] font-semibold hover:underline">
                            {a.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </button>
                          <button onClick={() => remove(a)} className="text-red-700 hover:underline">Delete</button>
                        </>
                      ) : (
                        <span className="text-[#64748B]">Protected</span>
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
