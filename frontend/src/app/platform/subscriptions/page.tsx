'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface SubRow {
  id: string;
  subscriptionNumber: string;
  status: string;
  startDate: string;
  nextBillingDate: string | null;
  organization: { id: string; code: string; name: string; lifecycleStatus: string };
  plan: { id: string; code: string; name: string; pricePaise: number };
}

interface Plan {
  id: string;
  name: string;
}

export default function PlatformSubscriptionsPage() {
  const qc = useQueryClient();
  const { data: subs, isLoading } = useQuery({
    queryKey: ['platform-subscriptions'],
    queryFn: () => apiFetch<SubRow[]>('/platform/subscriptions'),
  });
  const { data: plans } = useQuery({
    queryKey: ['platform-plans'],
    queryFn: () => apiFetch<Plan[]>('/platform/plans'),
  });

  async function changePlan(orgId: string, planId: string) {
    try {
      await apiFetch(`/platform/companies/${orgId}/change-subscription`, {
        method: 'POST',
        body: JSON.stringify({ planId }),
      });
      toast.success('Subscription plan updated.');
      qc.invalidateQueries({ queryKey: ['platform-subscriptions'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Update failed.');
    }
  }

  return (
    <AppShell title="Company Subscriptions">
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">Company Subscriptions</h2>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Subscription #</th>
                <th className="p-3">Company</th>
                <th className="p-3">Plan</th>
                <th className="p-3">Price</th>
                <th className="p-3">Status</th>
                <th className="p-3">Change Plan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !subs?.length ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No data available</td></tr>
              ) : (
                subs.map((s) => (
                  <tr key={s.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-semibold text-[#24465F]">{s.subscriptionNumber}</td>
                    <td className="p-3 font-medium">{s.organization.name} ({s.organization.code})</td>
                    <td className="p-3">{s.plan.name}</td>
                    <td className="p-3">₹{(s.plan.pricePaise / 100).toLocaleString('en-IN')}</td>
                    <td className="p-3">{s.status}</td>
                    <td className="p-3">
                      <select
                        value={s.plan.id}
                        onChange={(e) => changePlan(s.organization.id, e.target.value)}
                        className="px-2 py-1 rounded border border-[#E4E0D6] bg-white"
                      >
                        {plans?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </td>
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
