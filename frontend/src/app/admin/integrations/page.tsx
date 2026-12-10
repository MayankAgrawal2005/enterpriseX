'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch } from '@/lib/api';

export default function IntegrationsPage() {
  const { data, refetch } = useQuery({
    queryKey: ['admin', 'integrations'],
    queryFn: () =>
      apiFetch<{
        cards: Array<{ name: string; status: string; configured: boolean }>;
        recentEvents: Array<{ id: string; integration: string; eventType: string; reference: string | null; status: string; createdAt: string }>;
        emailLogs: Array<{ id: string; eventType: string; recipient: string; status: string; sanitizedError: string | null; createdAt: string }>;
      }>('/admin/integrations'),
  });

  return (
    <AppShell title="Integration Activity">
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Monitor connected services, sandbox adapters, and email delivery logs.</p>
          <button onClick={() => refetch()} className="ex-btn-primary px-3 py-1.5 text-xs font-medium">Refresh</button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {(data?.cards ?? []).map((c) => (
            <div key={c.name} className="ex-card p-4 space-y-2">
              <div className="text-sm font-semibold">{c.name}</div>
              <StatusPill status={c.status} />
            </div>
          ))}
        </div>

        <div className="ex-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Recent Email Delivery Logs</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
                <tr><th className="p-2.5">Event</th><th className="p-2.5">Recipient</th><th className="p-2.5">Status</th><th className="p-2.5">Error</th><th className="p-2.5">Time</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D6]">
                {(data?.emailLogs ?? []).map((e) => (
                  <tr key={e.id}>
                    <td className="p-2.5">{e.eventType}</td>
                    <td className="p-2.5">{e.recipient}</td>
                    <td className="p-2.5"><StatusPill status={e.status} /></td>
                    <td className="p-2.5 text-[#991B1B]">{e.sanitizedError || '-'}</td>
                    <td className="p-2.5">{new Date(e.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
