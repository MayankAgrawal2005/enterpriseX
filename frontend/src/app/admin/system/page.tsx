'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

export default function SystemOperationsPage() {
  const { data, refetch } = useQuery({
    queryKey: ['admin', 'system'],
    queryFn: () =>
      apiFetch<{
        health: Record<string, string>;
        outbox: { pending: number; failed: number };
      }>('/admin/system'),
  });
  const [checkResult, setCheckResult] = useState<{ status: string; checks: Record<string, number> } | null>(null);

  async function runCheck() {
    const res = await apiFetch<{ status: string; checks: Record<string, number> }>('/admin/system/consistency-check', {
      method: 'POST',
    });
    setCheckResult(res);
    toast.success(`Consistency check: ${res.status}`);
  }

  return (
    <AppShell title="System Operations">
      <div className="space-y-6">
        <div className="flex gap-3">
          <button onClick={() => refetch()} className="px-4 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm font-medium">Refresh Health</button>
          <button onClick={runCheck} className="ex-btn-primary px-4 py-2 text-sm font-medium">Run Consistency Check</button>
        </div>

        <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-4">
          {Object.entries(data?.health ?? {}).map(([k, v]) => (
            <div key={k} className="ex-card p-4 space-y-2">
              <div className="text-xs uppercase text-[#64748B] font-semibold">{k}</div>
              <StatusPill status={v} />
            </div>
          ))}
        </div>

        <div className="ex-card p-5 space-y-2">
          <h3 className="text-sm font-semibold">Transactional Outbox Summary</h3>
          <div className="text-sm">Pending Events: <strong>{data?.outbox.pending ?? 0}</strong> | Failed Events: <strong>{data?.outbox.failed ?? 0}</strong></div>
        </div>

        {checkResult && (
          <div className="ex-card p-5 space-y-2">
            <h3 className="text-sm font-semibold">Database Consistency Check: <StatusPill status={checkResult.status} /></h3>
            <pre className="text-xs bg-[#F7F4EB] p-3 rounded-lg">{JSON.stringify(checkResult.checks, null, 2)}</pre>
          </div>
        )}
      </div>
    </AppShell>
  );
}
