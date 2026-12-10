'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface ApprovalItem {
  id: string;
  requestNumber: string;
  transactionType: string;
  entityReference: string;
  amountPaise: number;
  priority: string;
  currentSequence: number;
  status: string;
  createdAt: string;
}

export default function PendingApprovalsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.approvals, 'PENDING'],
    queryFn: () => apiFetch<PaginatedResult<ApprovalItem>>('/approvals?status=PENDING'),
    refetchInterval: 20_000,
  });

  async function decide(id: string, action: 'approve' | 'reject' | 'return') {
    let remarks = '';
    if (action !== 'approve') {
      const input = window.prompt(`Please enter reason to ${action}:`);
      if (!input || !input.trim()) return;
      remarks = input.trim();
    }
    try {
      await apiFetch(`/approvals/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ remarks }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.purchaseOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders });
      toast.success(`Request ${action}ed.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Approval action failed.');
    }
  }

  return (
    <AppShell title="Pending Approvals">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr>
              <th className="p-3">Request #</th>
              <th className="p-3">Transaction Type</th>
              <th className="p-3">Reference #</th>
              <th className="p-3">Amount</th>
              <th className="p-3">Priority</th>
              <th className="p-3">Status</th>
              <th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {(data?.items ?? []).length === 0 ? (
              <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">No pending approvals in your queue.</td></tr>
            ) : (
              data?.items.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-medium">{a.requestNumber}</td>
                  <td className="p-3">{a.transactionType.replace(/_/g, ' ')}</td>
                  <td className="p-3 font-semibold">{a.entityReference}</td>
                  <td className="p-3">{formatINR(a.amountPaise)}</td>
                  <td className="p-3">{a.priority}</td>
                  <td className="p-3"><StatusPill status={a.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    <button onClick={() => decide(a.id, 'approve')} className="ex-btn-emerald px-2.5 py-1 font-medium">Approve</button>
                    <button onClick={() => decide(a.id, 'reject')} className="px-2.5 py-1 rounded bg-[#FEE2E2] text-[#991B1B] font-medium">Reject</button>
                    <button onClick={() => decide(a.id, 'return')} className="px-2.5 py-1 rounded border border-[#E4E0D6] text-[#64748B]">Return</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
