'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Loader2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface Registration {
  id: string;
  registrationRef: string;
  companyName: string;
  legalName: string | null;
  industry: string;
  companyEmail: string;
  companyPhone: string;
  addressLine1: string;
  city: string;
  state: string;
  pinCode: string;
  adminFullName: string;
  adminEmail: string;
  adminPhone: string;
  status: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  selectedPlan: { id: string; name: string; code: string };
}

export default function PlatformRegistrationsPage() {
  const qc = useQueryClient();
  const [statusTab, setStatusTab] = useState<string>('PENDING');
  const [selected, setSelected] = useState<Registration | null>(null);
  const [approveTarget, setApproveTarget] = useState<Registration | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Registration | null>(null);
  const [remarks, setRemarks] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [busy, setBusy] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['platform-registrations', statusTab],
    queryFn: () =>
      apiFetch<{ items: Registration[] }>(`/platform/registrations?status=${statusTab}&limit=50`),
  });

  async function handleStartReview(id: string) {
    try {
      await apiFetch(`/platform/registrations/${id}/start-review`, { method: 'POST' });
      toast.success('Marked as Under Review.');
      qc.invalidateQueries({ queryKey: ['platform-registrations'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update status.');
    }
  }

  async function handleApprove() {
    if (!approveTarget || busy) return;
    setBusy(true);
    try {
      await apiFetch(`/platform/registrations/${approveTarget.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ remarks, sendActivationEmail: true }),
      });
      toast.success('Company approved successfully. Administrator activation invitation has been queued.');
      setApproveTarget(null);
      setRemarks('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['platform-registrations'] }),
        qc.invalidateQueries({ queryKey: ['platform-companies'] }),
        qc.invalidateQueries({ queryKey: ['platform-dashboard'] }),
        qc.invalidateQueries({ queryKey: ['platform-admins'] }),
        qc.invalidateQueries({ queryKey: ['platform-users'] }),
        qc.invalidateQueries({ queryKey: ['platform-subscriptions'] }),
        qc.invalidateQueries({ queryKey: ['platform-notifications'] }),
      ]);
    } catch (err) {
      await qc.invalidateQueries({ queryKey: ['platform-registrations'] });
      if (err instanceof ApiClientError && (err.statusCode >= 500 || err.code === 'TRANSACTION_TIMEOUT')) {
        toast.error('Company approval could not be completed. Please try again.');
      } else {
        toast.error(err instanceof ApiClientError ? err.message : 'Company approval could not be completed. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (!rejectTarget || rejectionReason.trim().length < 3) {
      toast.error('Rejection reason is required.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/platform/registrations/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ rejectionReason, sendRejectionEmail: true }),
      });
      toast.success('Registration rejected.');
      setRejectTarget(null);
      setRejectionReason('');
      qc.invalidateQueries({ queryKey: ['platform-registrations'] });
      qc.invalidateQueries({ queryKey: ['platform-dashboard'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell title="Registration Requests">
      <div className="space-y-5">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#202C36]">Company Registration Requests</h2>
          <p className="text-xs text-[#64748B]">Review, approve, or reject incoming tenant registration applications.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusTab(st)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                statusTab === st ? 'bg-[#24465F] text-white' : 'bg-white border border-[#E4E0D6] text-[#202C36]'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Reference</th>
                <th className="p-3">Company Name</th>
                <th className="p-3">Industry</th>
                <th className="p-3">Requested Administrator</th>
                <th className="p-3">Selected Plan</th>
                <th className="p-3">Submitted Date</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !data?.items?.length ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No data available</td></tr>
              ) : (
                data.items.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-semibold text-[#24465F]">{r.registrationRef}</td>
                    <td className="p-3 font-medium">{r.companyName}</td>
                    <td className="p-3 text-[#64748B]">{r.industry}</td>
                    <td className="p-3">
                      <div>{r.adminFullName}</div>
                      <div className="text-[11px] text-[#64748B]">{r.adminEmail}</div>
                    </td>
                    <td className="p-3">{r.selectedPlan.name}</td>
                    <td className="p-3">{new Date(r.createdAt).toLocaleDateString()}</td>
                    <td className="p-3 font-semibold">{r.status}</td>
                    <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                      <button onClick={() => setSelected(r)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      {r.status === 'PENDING' && (
                        <button onClick={() => handleStartReview(r.id)} className="px-2 py-1 rounded border border-[#E4E0D6] hover:bg-[#EFEADF]">
                          Start Review
                        </button>
                      )}
                      {(r.status === 'PENDING' || r.status === 'UNDER_REVIEW') && (
                        <>
                          <button onClick={() => setApproveTarget(r)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E4F1E9] text-[#287D64] font-semibold">
                            <Check className="h-3.5 w-3.5" /> Approve
                          </button>
                          <button onClick={() => setRejectTarget(r)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#FEE2E2] text-[#991B1B] font-semibold">
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* View Details Modal */}
        {selected && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-lg w-full space-y-3 text-xs">
              <h3 className="text-base font-bold text-[#24465F]">{selected.registrationRef} — {selected.companyName}</h3>
              <p><strong>Industry:</strong> {selected.industry}</p>
              <p><strong>Company Contact:</strong> {selected.companyEmail} • {selected.companyPhone}</p>
              <p><strong>Address:</strong> {selected.addressLine1}, {selected.city}, {selected.state} {selected.pinCode}</p>
              <p><strong>Requested Admin:</strong> {selected.adminFullName} ({selected.adminEmail}, {selected.adminPhone})</p>
              <p><strong>Plan:</strong> {selected.selectedPlan.name}</p>
              <div className="flex justify-end pt-2">
                <button onClick={() => setSelected(null)} className="ex-btn-primary px-4 py-2 text-xs">Close</button>
              </div>
            </div>
          </div>
        )}

        {/* Approve Modal */}
        {approveTarget && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-md w-full space-y-4">
              <h3 className="text-base font-bold text-[#287D64]">Approve {approveTarget.companyName}</h3>
              <p className="text-xs text-[#64748B]">
                This will provision {approveTarget.companyName}, create EMP-0001 ({approveTarget.adminEmail}), initialize 26 accounts, and queue an activation email.
              </p>
              <textarea
                rows={2}
                placeholder="Optional administrative remarks..."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-xs"
              />
              <div className="flex justify-end gap-2">
                <button disabled={busy} onClick={() => setApproveTarget(null)} className="px-4 py-2 text-xs border border-[#E4E0D6] rounded-lg disabled:opacity-50">Cancel</button>
                <button disabled={busy} onClick={handleApprove} className="ex-btn-emerald px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {busy ? 'Approving Company...' : 'Confirm Approval'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Reject Modal */}
        {rejectTarget && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-md w-full space-y-4">
              <h3 className="text-base font-bold text-[#991B1B]">Reject {rejectTarget.companyName}</h3>
              <textarea
                rows={3}
                placeholder="Rejection reason (required)..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-xs"
              />
              <div className="flex justify-end gap-2">
                <button onClick={() => setRejectTarget(null)} className="px-4 py-2 text-xs border border-[#E4E0D6] rounded-lg">Cancel</button>
                <button disabled={busy} onClick={handleReject} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#991B1B] text-white">
                  {busy ? 'Rejecting...' : 'Confirm Rejection'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
