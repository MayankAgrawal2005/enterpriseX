'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function QuotationsPage() {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.quotations,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; quotationNumber: string; grandTotalPaise: number; status: string; customer: { name: string } }>>('/sales/quotations'),
  });

  return (
    <AppShell title="Quotations">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Quotation #</th><th className="p-3">Customer</th><th className="p-3">Grand Total</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {(data?.items ?? []).length === 0 ? (
              <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No quotations created yet.</td></tr>
            ) : (
              data?.items.map((q) => (
                <tr key={q.id}>
                  <td className="p-3 font-medium">{q.quotationNumber}</td>
                  <td className="p-3">{q.customer.name}</td>
                  <td className="p-3">{formatINR(q.grandTotalPaise)}</td>
                  <td className="p-3"><StatusPill status={q.status} /></td>
                  <td className="p-3 text-xs"><a href={`/api/v1/sales/quotations/${q.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">PDF</a></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
