'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface IntegrationData {
  services: Record<string, string>;
  recentEmails: Array<{
    id: string;
    eventType: string;
    status: string;
    provider: string;
    createdAt: string;
    organization: { code: string; name: string } | null;
  }>;
}

export default function PlatformIntegrationsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['platform-integrations'],
    queryFn: () => apiFetch<IntegrationData>('/platform/integrations'),
  });

  return (
    <AppShell title="Integration Monitoring">
      <div className="space-y-5">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">Integration Monitoring</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {Object.entries(data?.services || {}).map(([k, v]) => (
            <div key={k} className="ex-card p-4 flex items-center justify-between">
              <span className="capitalize font-medium text-[#64748B]">{k.replace(/([A-Z])/g, ' $1')}</span>
              <span className={`font-bold ${v === 'CONNECTED' || v === 'CONFIGURED' ? 'text-[#287D64]' : 'text-[#991B1B]'}`}>{v}</span>
            </div>
          ))}
        </div>

        <div className="ex-card overflow-x-auto">
          <div className="p-4 border-b border-[#E4E0D6] font-semibold text-sm">Recent Email Dispatch Log</div>
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Organization</th>
                <th className="p-3">Event Type</th>
                <th className="p-3">Provider</th>
                <th className="p-3">Status</th>
                <th className="p-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !data?.recentEmails.length ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No email logs yet</td></tr>
              ) : (
                data.recentEmails.map((e) => (
                  <tr key={e.id}>
                    <td className="p-3">{e.organization?.name || 'Platform'}</td>
                    <td className="p-3">{e.eventType}</td>
                    <td className="p-3">{e.provider}</td>
                    <td className="p-3 font-semibold">{e.status}</td>
                    <td className="p-3 text-[#64748B]">{new Date(e.createdAt).toLocaleString()}</td>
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
