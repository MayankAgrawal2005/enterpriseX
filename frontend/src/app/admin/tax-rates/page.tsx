'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function TaxRatesPage() {
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.taxRates,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string; percentage: string; taxType: string; status: string }>>('/admin/tax-rates'),
  });

  return (
    <AppShell title="Tax Rates">
      <div className="ex-card overflow-x-auto max-w-3xl">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Code</th><th className="p-3">Name</th><th className="p-3">Rate %</th><th className="p-3">Type</th><th className="p-3">Status</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {items.map((t) => (
              <tr key={t.id}><td className="p-3 font-medium">{t.code}</td><td className="p-3">{t.name}</td><td className="p-3">{Number(t.percentage)}%</td><td className="p-3">{t.taxType}</td><td className="p-3"><StatusPill status={t.status} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
