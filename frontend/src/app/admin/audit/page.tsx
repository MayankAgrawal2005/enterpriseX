'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface AuditItem {
  id: string;
  actorRole: string | null;
  action: string;
  module: string;
  entityType: string;
  entityReference: string | null;
  requestId: string;
  createdAt: string;
}

export default function AuditPage() {
  const { data } = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: () => apiFetch<PaginatedResult<AuditItem>>('/admin/audit?pageSize=25'),
  });

  return (
    <AppShell title="Audit Trail">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-[#EFEADF] text-left uppercase text-[#64748B]">
            <tr>
              <th className="p-3">Timestamp</th>
              <th className="p-3">Module</th>
              <th className="p-3">Action</th>
              <th className="p-3">Role</th>
              <th className="p-3">Entity</th>
              <th className="p-3">Reference</th>
              <th className="p-3">Request ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {(data?.items ?? []).map((a) => (
              <tr key={a.id}>
                <td className="p-3">{new Date(a.createdAt).toLocaleString()}</td>
                <td className="p-3 font-medium">{a.module}</td>
                <td className="p-3">{a.action}</td>
                <td className="p-3">{a.actorRole || '-'}</td>
                <td className="p-3">{a.entityType}</td>
                <td className="p-3">{a.entityReference || '-'}</td>
                <td className="p-3 font-mono text-[11px]">{a.requestId.slice(0, 8)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
