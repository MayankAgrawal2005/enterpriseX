'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function ApprovalHistoryPage() {
  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.approvals, 'HISTORY'],
    queryFn: () =>
      apiFetch<PaginatedResult<{ id: string; requestNumber: string; transactionType: string; entityReference: string; amountPaise: number; status: string; updatedAt: string }>>('/approvals?status=HISTORY'),
  });

  return (
    <AppShell title="Approval History">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Request #</th><th className="p-3">Type</th><th className="p-3">Reference</th><th className="p-3">Amount</th><th className="p-3">Decision</th><th className="p-3">Updated</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {(data?.items ?? []).map((a) => (
              <tr key={a.id}>
                <td className="p-3 font-medium">{a.requestNumber}</td>
                <td className="p-3">{a.transactionType.replace(/_/g, ' ')}</td>
                <td className="p-3">{a.entityReference}</td>
                <td className="p-3">{formatINR(a.amountPaise)}</td>
                <td className="p-3"><StatusPill status={a.status} /></td>
                <td className="p-3 text-xs">{new Date(a.updatedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
