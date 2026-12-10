'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface AuditRow {
  id: string;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityReference: string | null;
  createdAt: string;
}

export default function PlatformAuditPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['platform-audit'],
    queryFn: () => apiFetch<{ items: AuditRow[] }>('/platform/audit?limit=50'),
  });

  return (
    <AppShell title="Platform Audit Logs">
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">Platform Audit Logs</h2>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Timestamp</th>
                <th className="p-3">Action</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Reference</th>
                <th className="p-3">Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !data?.items?.length ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No audit entries yet</td></tr>
              ) : (
                data.items.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3 text-[#64748B]">{new Date(a.createdAt).toLocaleString()}</td>
                    <td className="p-3 font-semibold text-[#24465F]">{a.action}</td>
                    <td className="p-3">{a.entityType}</td>
                    <td className="p-3">{a.entityReference || '—'}</td>
                    <td className="p-3">{a.actorEmail || 'system'}</td>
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
