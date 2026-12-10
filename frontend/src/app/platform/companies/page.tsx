'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Eye, ShieldOff, RefreshCw, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface CompanyRow {
  id: string;
  code: string;
  name: string;
  industry: string;
  lifecycleStatus: string;
  createdAt: string;
  subscription?: { plan: { id: string; name: string; code: string } } | null;
  users: Array<{ id: string; fullName: string; email: string; invitationStatus: string }>;
  _count: { users: number };
}

interface Plan {
  id: string;
  name: string;
  code: string;
}

export default function PlatformCompaniesPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<CompanyRow | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    companyName: '',
    legalName: '',
    industry: 'Clothing & Apparel',
    companyEmail: '',
    companyPhone: '',
    addressLine1: '',
    city: '',
    state: '',
    pinCode: '',
    planId: '',
    adminFullName: '',
    adminEmail: '',
    adminPhone: '',
    sendActivationEmail: true,
  });

  const { data: plans } = useQuery({
    queryKey: ['platform-plans'],
    queryFn: () => apiFetch<Plan[]>('/platform/plans'),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['platform-companies', search, statusFilter, page],
    queryFn: () =>
      apiFetch<{ items: CompanyRow[]; meta: { total: number; totalPages: number } }>(
        `/platform/companies?page=${page}&limit=10&search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`
      ),
  });

  async function handleCreateCompany(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/platform/companies', {
        method: 'POST',
        body: JSON.stringify({ ...form, planId: form.planId || plans?.[0]?.id }),
      });
      toast.success('Company created and initialized.');
      setShowAdd(false);
      qc.invalidateQueries({ queryKey: ['platform-companies'] });
      qc.invalidateQueries({ queryKey: ['platform-dashboard'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create company.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSuspend() {
    if (!suspendTarget || suspendReason.trim().length < 3) {
      toast.error('Please provide a suspension reason.');
      return;
    }
    try {
      await apiFetch(`/platform/companies/${suspendTarget.id}/suspend`, {
        method: 'POST',
        body: JSON.stringify({ reason: suspendReason }),
      });
      toast.success('Company suspended.');
      setSuspendTarget(null);
      setSuspendReason('');
      qc.invalidateQueries({ queryKey: ['platform-companies'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to suspend company.');
    }
  }

  async function handleReactivate(id: string) {
    try {
      await apiFetch(`/platform/companies/${id}/reactivate`, { method: 'POST' });
      toast.success('Company reactivated.');
      qc.invalidateQueries({ queryKey: ['platform-companies'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to reactivate company.');
    }
  }

  async function handleResendInvite(id: string) {
    try {
      await apiFetch(`/platform/companies/${id}/resend-invitation`, { method: 'POST' });
      toast.success('Administrator invitation processed.');
      qc.invalidateQueries({ queryKey: ['platform-companies'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to resend invitation.');
    }
  }

  return (
    <AppShell title="Companies">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#202C36]">Registered Companies</h2>
            <p className="text-xs text-[#64748B]">Manage independent tenant organizations, subscriptions, and lifecycle statuses.</p>
          </div>
          <button
            onClick={() => setShowAdd(true)}
            className="ex-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" /> Add Company
          </button>
        </div>

        <div className="ex-card p-4 flex flex-wrap gap-3">
          <div className="flex items-center bg-[#F7F4EB] border border-[#E4E0D6] rounded-lg px-3 py-1.5 flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-[#64748B] mr-2" />
            <input
              type="text"
              placeholder="Search by company name or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-xs w-full focus:outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E4E0D6] bg-white text-xs"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="PENDING_ACTIVATION">PENDING_ACTIVATION</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="INACTIVE">INACTIVE</option>
          </select>
        </div>

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] text-[#202C36] font-semibold">
              <tr>
                <th className="p-3">Company Code</th>
                <th className="p-3">Company Name</th>
                <th className="p-3">Industry</th>
                <th className="p-3">ERP Administrator</th>
                <th className="p-3">Staff</th>
                <th className="p-3">Plan</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading companies...</td></tr>
              ) : !data?.items?.length ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No data available</td></tr>
              ) : (
                data.items.map((c) => {
                  const admin = c.users[0];
                  return (
                    <tr key={c.id} className="hover:bg-[#F7F4EB]/60">
                      <td className="p-3 font-semibold text-[#24465F]">{c.code}</td>
                      <td className="p-3 font-medium">{c.name}</td>
                      <td className="p-3 text-[#64748B]">{c.industry}</td>
                      <td className="p-3">
                        <div>{admin?.fullName || '—'}</div>
                        <div className="text-[11px] text-[#64748B]">{admin?.email || ''}</div>
                      </td>
                      <td className="p-3">{c._count.users}</td>
                      <td className="p-3">{c.subscription?.plan.name || '—'}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          c.lifecycleStatus === 'ACTIVE' ? 'bg-[#E4F1E9] text-[#287D64]' :
                          c.lifecycleStatus === 'SUSPENDED' ? 'bg-[#FEE2E2] text-[#991B1B]' :
                          'bg-[#FEF3C7] text-[#92400E]'
                        }`}>
                          {c.lifecycleStatus}
                        </span>
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <Link href={`/platform/companies/${c.id}`} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                          <Eye className="h-3.5 w-3.5" /> View
                        </Link>
                        {admin && admin.invitationStatus !== 'ACCEPTED' && (
                          <button onClick={() => handleResendInvite(c.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                            <Mail className="h-3.5 w-3.5" /> Resend Invite
                          </button>
                        )}
                        {c.lifecycleStatus === 'SUSPENDED' ? (
                          <button onClick={() => handleReactivate(c.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E4F1E9] text-[#287D64]">
                            <RefreshCw className="h-3.5 w-3.5" /> Reactivate
                          </button>
                        ) : (
                          <button onClick={() => setSuspendTarget(c)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#FEE2E2] text-[#991B1B]">
                            <ShieldOff className="h-3.5 w-3.5" /> Suspend
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Add Company Modal */}
        {showAdd && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleCreateCompany} className="ex-card p-6 max-w-2xl w-full max-h-[90vh] overflow-y-auto space-y-4">
              <h3 className="text-base font-bold text-[#24465F]">Add Company</h3>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <input required placeholder="Company Name *" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input placeholder="Industry *" required value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required type="email" placeholder="Company Email *" value={form.companyEmail} onChange={(e) => setForm({ ...form, companyEmail: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required placeholder="Company Phone *" value={form.companyPhone} onChange={(e) => setForm({ ...form, companyPhone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required placeholder="Address Line 1 *" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] sm:col-span-2" />
                <input required placeholder="City *" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required placeholder="State *" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required placeholder="PIN Code *" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <select value={form.planId || plans?.[0]?.id || ''} onChange={(e) => setForm({ ...form, planId: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
                  {plans?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <input required placeholder="Administrator Full Name *" value={form.adminFullName} onChange={(e) => setForm({ ...form, adminFullName: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required type="email" placeholder="Administrator Email *" value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input required placeholder="Administrator Phone *" value={form.adminPhone} onChange={(e) => setForm({ ...form, adminPhone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-xs border border-[#E4E0D6] rounded-lg">Cancel</button>
                <button type="submit" disabled={submitting} className="ex-btn-primary px-4 py-2 text-xs font-semibold">
                  {submitting ? 'Creating...' : 'Create Company'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Suspend Modal */}
        {suspendTarget && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-md w-full space-y-4">
              <h3 className="text-base font-bold text-[#991B1B]">Suspend {suspendTarget.name}</h3>
              <p className="text-xs text-[#64748B]">All active organization sessions will be revoked immediately.</p>
              <textarea
                rows={3}
                placeholder="Reason for suspension (required)..."
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-xs"
              />
              <div className="flex justify-end gap-2">
                <button onClick={() => setSuspendTarget(null)} className="px-4 py-2 text-xs border border-[#E4E0D6] rounded-lg">Cancel</button>
                <button onClick={handleSuspend} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#991B1B] text-white">Suspend Company</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
