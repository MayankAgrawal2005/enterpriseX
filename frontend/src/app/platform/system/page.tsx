'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface SystemData {
  uptimeSeconds: number;
  nodeVersion: string;
  sequences: Array<{ id: string; prefix: string; lastNumber: number }>;
  outbox: { pending: number; failed: number };
}

export default function PlatformSystemPage() {
  const { data } = useQuery({
    queryKey: ['platform-system'],
    queryFn: () => apiFetch<SystemData>('/platform/system'),
  });

  return (
    <AppShell title="System Operations">
      <div className="space-y-5">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">System Operations</h2>
        <div className="grid sm:grid-cols-4 gap-4 text-xs">
          <div className="ex-card p-4">Uptime: <strong className="block text-lg text-[#24465F]">{data?.uptimeSeconds ?? 0}s</strong></div>
          <div className="ex-card p-4">Runtime: <strong className="block text-lg text-[#24465F]">{data?.nodeVersion ?? '—'}</strong></div>
          <div className="ex-card p-4">Pending Outbox: <strong className="block text-lg text-[#287D64]">{data?.outbox.pending ?? 0}</strong></div>
          <div className="ex-card p-4">Failed Outbox: <strong className="block text-lg text-[#991B1B]">{data?.outbox.failed ?? 0}</strong></div>
        </div>
        <div className="ex-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Platform Document Sequences</h3>
          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            {data?.sequences.map((s) => (
              <div key={s.id} className="p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
                <span className="text-[#64748B]">{s.prefix}:</span> <strong className="text-[#24465F]">{s.lastNumber}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
