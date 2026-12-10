'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface AnalyticsRow {
  id: string;
  code: string;
  name: string;
  industry: string;
  lifecycleStatus: string;
  subscription?: { plan: { name: string } } | null;
  _count: { users: number; branches: number; warehouses: number; products: number };
}

export default function PlatformAnalyticsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['platform-analytics'],
    queryFn: () => apiFetch<{ companies: AnalyticsRow[] }>('/platform/analytics'),
  });

  return (
    <AppShell title="Platform Analytics">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-bold text-[#202C36]">Platform Analytics</h2>
          <a
            href="/api/v1/platform/analytics?format=csv"
            className="ex-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="h-4 w-4" /> Export CSV
          </a>
        </div>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Code</th>
                <th className="p-3">Company</th>
                <th className="p-3">Industry</th>
                <th className="p-3">Plan</th>
                <th className="p-3">Staff</th>
                <th className="p-3">Branches</th>
                <th className="p-3">Warehouses</th>
                <th className="p-3">Products</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !data?.companies.length ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No data available</td></tr>
              ) : (
                data.companies.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3 font-semibold text-[#24465F]">{c.code}</td>
                    <td className="p-3 font-medium">{c.name}</td>
                    <td className="p-3">{c.industry}</td>
                    <td className="p-3">{c.subscription?.plan.name || '—'}</td>
                    <td className="p-3">{c._count.users}</td>
                    <td className="p-3">{c._count.branches}</td>
                    <td className="p-3">{c._count.warehouses}</td>
                    <td className="p-3">{c._count.products}</td>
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
