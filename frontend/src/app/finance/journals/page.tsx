'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Loader2, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface JournalLineItem {
  id: string;
  accountId: string;
  description?: string | null;
  debitPaise: number;
  creditPaise: number;
  account?: { code: string; name: string };
}

interface JournalItem {
  id: string;
  journalNumber: string;
  journalDate: string;
  referenceType: string;
  description: string;
  totalDebitPaise: number;
  totalCreditPaise: number;
  status: string;
  financialPeriod?: { name: string; status: string };
  lines?: JournalLineItem[];
}

interface AccountOption {
  id: string;
  code: string;
  name: string;
  accountType: string;
  isControlAccount: boolean;
  allowManualPosting: boolean;
  status: string;
}

interface DraftLine {
  accountId: string;
  description: string;
  debitInr: string;
  creditInr: string;
}

export default function JournalEntriesPage() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [viewJournal, setViewJournal] = useState<JournalItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [form, setForm] = useState({
    journalDate: new Date().toISOString().slice(0, 10),
    branchId: '',
    departmentId: '',
    referenceNumber: '',
    description: '',
  });
  const [lines, setLines] = useState<DraftLine[]>([
    { accountId: '', description: '', debitInr: '', creditInr: '' },
    { accountId: '', description: '', debitInr: '', creditInr: '' },
  ]);

  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.journals,
    queryFn: () => apiFetch<PaginatedResult<JournalItem>>('/finance/journals'),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<AccountOption[]>('/finance/accounts'),
  });
  const { data: branches = [] } = useQuery({
    queryKey: QUERY_KEYS.branches,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/admin/branches'),
  });
  const { data: departments = [] } = useQuery({
    queryKey: QUERY_KEYS.departments,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/admin/departments'),
  });

  const postableAccounts = accounts.filter(
    (a) => a.status === 'ACTIVE' && !a.isControlAccount && a.allowManualPosting
  );

  const totalDebitPaise = lines.reduce((s, l) => s + (l.debitInr ? rupeesToPaise(l.debitInr) : 0), 0);
  const totalCreditPaise = lines.reduce((s, l) => s + (l.creditInr ? rupeesToPaise(l.creditInr) : 0), 0);
  const diffPaise = totalDebitPaise - totalCreditPaise;
  const isBalanced = totalDebitPaise > 0 && diffPaise === 0;

  async function invalidateFinance() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: QUERY_KEYS.journals }),
      qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals }),
      qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard }),
      qc.invalidateQueries({ queryKey: ['onboarding-checklist'] }),
    ]);
  }

  async function handleCreate(submitForApproval: boolean) {
    if (!form.description.trim()) {
      toast.error('Description is required.');
      return;
    }
    if (!isBalanced) {
      toast.error('Journal entry must be balanced (Total Debit must equal Total Credit > ₹0).');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/finance/journals', {
        method: 'POST',
        body: JSON.stringify({
          journalDate: form.journalDate,
          branchId: form.branchId || null,
          departmentId: form.departmentId || null,
          referenceNumber: form.referenceNumber || null,
          description: form.description,
          submitForApproval,
          lines: lines.map((l) => ({
            accountId: l.accountId,
            description: l.description || undefined,
            debitPaise: l.debitInr ? rupeesToPaise(l.debitInr) : 0,
            creditPaise: l.creditInr ? rupeesToPaise(l.creditInr) : 0,
          })),
        }),
      });
      await invalidateFinance();
      toast.success(submitForApproval ? 'Journal submitted for approval.' : 'Journal draft saved.');
      setShowCreate(false);
      setForm({ journalDate: new Date().toISOString().slice(0, 10), branchId: '', departmentId: '', referenceNumber: '', description: '' });
      setLines([
        { accountId: '', description: '', debitInr: '', creditInr: '' },
        { accountId: '', description: '', debitInr: '', creditInr: '' },
      ]);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create journal entry.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitDraft(id: string) {
    setBusyId(id);
    try {
      await apiFetch(`/finance/journals/${id}/submit`, { method: 'POST' });
      await invalidateFinance();
      toast.success('Journal submitted for approval.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Submission failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteDraft(id: string) {
    if (!confirm('Delete this draft journal entry?')) return;
    setBusyId(id);
    try {
      await apiFetch(`/finance/journals/${id}`, { method: 'DELETE' });
      await invalidateFinance();
      toast.success('Draft journal deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function postJournal(id: string) {
    setBusyId(id);
    try {
      await apiFetch(`/finance/journals/${id}/post`, { method: 'POST' });
      await invalidateFinance();
      toast.success('Journal posted to General Ledger.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Post failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function reverseJournal(id: string) {
    const reason = prompt('Enter reversal reason:');
    if (!reason || reason.trim().length < 2) return;
    setBusyId(id);
    try {
      await apiFetch(`/finance/journals/${id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      await invalidateFinance();
      toast.success('Journal reversed with compensating entry.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Reversal failed.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell title="Journal Entries">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <p className="text-sm text-[#64748B]">
            Create manual double-entry journals, submit for approval, and post approved entries to the General Ledger.
          </p>
          <button onClick={() => setShowCreate(!showCreate)} className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Create Journal Entry
          </button>
        </div>

        {showCreate && (
          <div className="ex-card p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[#24465F]">New Manual Journal Entry</h3>
            <div className="grid sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium mb-1">Transaction Date *</label>
                <input type="date" value={form.journalDate} onChange={(e) => setForm({ ...form, journalDate: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              </div>
              <div>
                <label className="block font-medium mb-1">Branch (Optional)</label>
                <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                  <option value="">Organization-Wide</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Department (Optional)</label>
                <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                  <option value="">None</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Reference Number</label>
                <input placeholder="e.g. SS-CAPITAL-001" value={form.referenceNumber} onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              </div>
              <div className="sm:col-span-4">
                <label className="block font-medium mb-1">Description *</label>
                <input placeholder="e.g. Initial capital investment" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#24465F]">Accounting Lines (Control accounts excluded)</span>
                <button
                  type="button"
                  onClick={() => setLines([...lines, { accountId: '', description: '', debitInr: '', creditInr: '' }])}
                  className="px-2.5 py-1 rounded border border-[#E4E0D6] bg-white hover:bg-[#EFEADF]"
                >
                  + Add Line
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-[#E4E0D6]">
                  <thead className="bg-[#EFEADF]">
                    <tr>
                      <th className="p-2 text-left">Account *</th>
                      <th className="p-2 text-left">Line Description</th>
                      <th className="p-2 text-left">Debit (INR)</th>
                      <th className="p-2 text-left">Credit (INR)</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, idx) => (
                      <tr key={idx} className="border-t border-[#E4E0D6]">
                        <td className="p-1.5">
                          <select
                            value={l.accountId}
                            onChange={(e) => {
                              const next = [...lines];
                              next[idx].accountId = e.target.value;
                              setLines(next);
                            }}
                            className="w-full px-2 py-1.5 rounded border border-[#E4E0D6] bg-white"
                            required
                          >
                            <option value="">Select Account</option>
                            {postableAccounts.map((a) => (
                              <option key={a.id} value={a.id}>{a.code} — {a.name} ({a.accountType})</option>
                            ))}
                          </select>
                        </td>
                        <td className="p-1.5">
                          <input
                            value={l.description}
                            onChange={(e) => {
                              const next = [...lines];
                              next[idx].description = e.target.value;
                              setLines(next);
                            }}
                            className="w-full px-2 py-1.5 rounded border border-[#E4E0D6]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={l.debitInr}
                            onChange={(e) => {
                              const next = [...lines];
                              next[idx].debitInr = e.target.value;
                              if (e.target.value) next[idx].creditInr = '';
                              setLines(next);
                            }}
                            className="w-28 px-2 py-1.5 rounded border border-[#E4E0D6]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={l.creditInr}
                            onChange={(e) => {
                              const next = [...lines];
                              next[idx].creditInr = e.target.value;
                              if (e.target.value) next[idx].debitInr = '';
                              setLines(next);
                            }}
                            className="w-28 px-2 py-1.5 rounded border border-[#E4E0D6]"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          {lines.length > 2 && (
                            <button type="button" onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="text-[#991B1B]">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
                <div className="flex gap-4">
                  <span>Total Debit: <strong>{formatINR(totalDebitPaise)}</strong></span>
                  <span>Total Credit: <strong>{formatINR(totalCreditPaise)}</strong></span>
                  <span>Difference: <strong>{formatINR(Math.abs(diffPaise))}</strong></span>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full font-semibold ${isBalanced ? 'bg-[#E4F1E9] text-[#287D64]' : 'bg-[#FEE2E2] text-[#991B1B]'}`}>
                  {isBalanced ? 'Balanced' : 'Unbalanced'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={submitting} onClick={() => handleCreate(false)} className="px-4 py-2 rounded-lg border border-[#E4E0D6] bg-white font-medium">
                {submitting ? 'Saving...' : 'Save Draft'}
              </button>
              <button type="button" disabled={submitting} onClick={() => handleCreate(true)} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {submitting ? 'Submitting for Approval...' : 'Submit for Approval'}
              </button>
              <button type="button" disabled={submitting} onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </div>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Journal #</th>
                <th className="p-3">Date</th>
                <th className="p-3">Reference Type</th>
                <th className="p-3">Description</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">Loading journal entries...</td></tr>
              ) : !(data?.items ?? []).length ? (
                <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">No journal entries available.</td></tr>
              ) : (
                (data?.items ?? []).map((j) => (
                  <tr key={j.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{j.journalNumber}</td>
                    <td className="p-3">{new Date(j.journalDate).toLocaleDateString()}</td>
                    <td className="p-3 text-xs">{j.referenceType}</td>
                    <td className="p-3">{j.description}</td>
                    <td className="p-3 font-medium">{formatINR(j.totalDebitPaise)}</td>
                    <td className="p-3"><StatusPill status={j.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => setViewJournal(j)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      {(j.status === 'DRAFT' || j.status === 'REJECTED') && (
                        <button disabled={busyId === j.id} onClick={() => submitDraft(j.id)} className="inline-flex items-center gap-1 text-[#287D64] font-semibold hover:underline">
                          <Send className="h-3.5 w-3.5" /> Submit
                        </button>
                      )}
                      {j.status === 'DRAFT' && (
                        <button disabled={busyId === j.id} onClick={() => deleteDraft(j.id)} className="text-[#991B1B] hover:underline">
                          Delete
                        </button>
                      )}
                      {j.status === 'APPROVED' && (
                        <button disabled={busyId === j.id} onClick={() => postJournal(j.id)} className="text-[#287D64] font-semibold hover:underline">
                          {busyId === j.id ? 'Posting Journal...' : 'Post Journal'}
                        </button>
                      )}
                      {j.status === 'POSTED' && (
                        <button disabled={busyId === j.id} onClick={() => reverseJournal(j.id)} className="inline-flex items-center gap-1 text-[#92400E] hover:underline">
                          <RotateCcw className="h-3.5 w-3.5" /> Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {viewJournal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-2xl w-full space-y-4 text-xs">
              <div className="flex justify-between items-center">
                <h3 className="text-base font-bold text-[#24465F]">{viewJournal.journalNumber} — {viewJournal.description}</h3>
                <StatusPill status={viewJournal.status} />
              </div>
              <table className="w-full border border-[#E4E0D6]">
                <thead className="bg-[#EFEADF]">
                  <tr>
                    <th className="p-2 text-left">Account</th>
                    <th className="p-2 text-left">Line Description</th>
                    <th className="p-2 text-right">Debit</th>
                    <th className="p-2 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {(viewJournal.lines ?? []).map((l) => (
                    <tr key={l.id} className="border-t border-[#E4E0D6]">
                      <td className="p-2 font-medium">{l.account?.code} — {l.account?.name}</td>
                      <td className="p-2 text-[#64748B]">{l.description || '—'}</td>
                      <td className="p-2 text-right">{formatINR(l.debitPaise)}</td>
                      <td className="p-2 text-right">{formatINR(l.creditPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex justify-end">
                <button onClick={() => setViewJournal(null)} className="ex-btn-primary px-4 py-2">Close</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
