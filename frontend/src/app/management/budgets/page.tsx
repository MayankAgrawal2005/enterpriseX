'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

interface BudgetItem {
  id: string;
  name: string;
  fiscalYear: string;
  allocatedPaise: number;
  committedPaise: number;
  actualPaise: number;
  availablePaise: number;
  utilizationPct: number;
  status: string;
  department: { name: string };
}

export default function DepartmentBudgetsPage() {
  const { data: budgets = [] } = useQuery({
    queryKey: QUERY_KEYS.budgets,
    queryFn: () => apiFetch<BudgetItem[]>('/finance/budgets'),
  });

  return (
    <AppShell title="Department Budgets">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr>
              <th className="p-3">Budget Name</th>
              <th className="p-3">Department</th>
              <th className="p-3">FY</th>
              <th className="p-3">Allocated</th>
              <th className="p-3">Committed</th>
              <th className="p-3">Actual</th>
              <th className="p-3">Available</th>
              <th className="p-3">Utilization</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {budgets.map((b) => (
              <tr key={b.id}>
                <td className="p-3 font-medium">{b.name}</td>
                <td className="p-3">{b.department.name}</td>
                <td className="p-3">{b.fiscalYear}</td>
                <td className="p-3">{formatINR(b.allocatedPaise)}</td>
                <td className="p-3">{formatINR(b.committedPaise)}</td>
                <td className="p-3">{formatINR(b.actualPaise)}</td>
                <td className="p-3 font-semibold text-[#287D64]">{formatINR(b.availablePaise)}</td>
                <td className="p-3">{b.utilizationPct}%</td>
                <td className="p-3"><StatusPill status={b.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
