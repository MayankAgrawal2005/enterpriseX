'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

export default function AiManagementPage() {
  const { data } = useQuery({
    queryKey: ['ai', 'management'],
    queryFn: () =>
      apiFetch<{
        config: { enabled: boolean; provider: string; model: string; dailyLimit: number };
        activePromptVersion: string;
        totalRequests: number;
        agentRuns: Array<{ id: string; workflowName: string; status: string; currentState: string; createdAt: string }>;
      }>('/ai/management'),
  });

  return (
    <AppShell title="AI Management">
      <div className="space-y-6">
        <div className="grid sm:grid-cols-4 gap-4">
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Provider</div><div className="font-semibold mt-1">{data?.config.provider || '-'}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Active Model</div><div className="font-semibold mt-1">{data?.config.model || '-'}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Prompt Version</div><div className="font-semibold mt-1">{data?.activePromptVersion || '-'}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Total AI Requests</div><div className="font-semibold mt-1">{data?.totalRequests ?? 0}</div></div>
        </div>

        <div className="ex-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Recent Agent Runs</h3>
          <table className="w-full text-xs">
            <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
              <tr><th className="p-2.5">Workflow</th><th className="p-2.5">State</th><th className="p-2.5">Status</th><th className="p-2.5">Created</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.agentRuns ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="p-2.5 font-medium">{r.workflowName}</td>
                  <td className="p-2.5">{r.currentState}</td>
                  <td className="p-2.5"><StatusPill status={r.status} /></td>
                  <td className="p-2.5">{new Date(r.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
