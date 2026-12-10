'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function UnitsPage() {
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.units,
    queryFn: () => apiFetch<Array<{ id: string; symbol: string; name: string; allowsFractionalQuantity: boolean; status: string }>>('/admin/units'),
  });

  return (
    <AppShell title="Units of Measure">
      <div className="ex-card overflow-x-auto max-w-3xl">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Symbol</th><th className="p-3">Name</th><th className="p-3">Fractional Allowed</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {items.map((u) => (
              <tr key={u.id}><td className="p-3 font-medium">{u.symbol}</td><td className="p-3">{u.name}</td><td className="p-3">{u.allowsFractionalQuantity ? 'Yes' : 'No'}</td><td className="p-3"><StatusPill status={u.status} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
