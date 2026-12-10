'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function ApprovalRulesPage() {
  const { data: rules = [] } = useQuery({
    queryKey: QUERY_KEYS.approvalRules,
    queryFn: () => apiFetch<Array<{ id: string; name: string; transactionType: string; minAmountPaise: number; maxAmountPaise: number | null; isActive: boolean; description: string | null }>>('/admin/approval-rules'),
  });

  return (
    <AppShell title="Approval Rules">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr>
              <th className="p-3">Rule Name</th>
              <th className="p-3">Transaction Type</th>
              <th className="p-3">Min Amount</th>
              <th className="p-3">Max Amount</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {rules.map((r) => (
              <tr key={r.id}>
                <td className="p-3 font-medium">{r.name}</td>
                <td className="p-3">{r.transactionType.replace(/_/g, ' ')}</td>
                <td className="p-3">{formatINR(r.minAmountPaise)}</td>
                <td className="p-3">{r.maxAmountPaise ? formatINR(r.maxAmountPaise) : 'Unlimited'}</td>
                <td className="p-3"><StatusPill status={r.isActive ? 'ACTIVE' : 'INACTIVE'} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
