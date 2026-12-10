'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface OrgSubscriptionData {
  subscription: {
    subscriptionNumber: string;
    status: string;
    startDate: string;
    nextBillingDate: string | null;
    plan: {
      code: string;
      name: string;
      pricePaise: number;
      billingInterval: string;
      maxActiveStaff: number;
      maxActiveBranches: number;
      maxActiveWarehouses: number;
      maxActiveProducts: number;
    };
  } | null;
  usage: {
    activeStaff: number;
    activeBranches: number;
    activeWarehouses: number;
    activeProducts: number;
  };
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    billingPeriod: string;
    amountPaise: number;
    paymentStatus: string;
    dueDate: string;
  }>;
}

export default function MySubscriptionPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['org-subscription'],
    queryFn: () => apiFetch<OrgSubscriptionData>('/admin/subscription'),
  });

  const sub = data?.subscription;
  return (
    <AppShell title="My Subscription">
      <div className="space-y-5">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">My Subscription</h2>
        {isLoading ? (
          <div className="ex-card p-6 text-xs text-[#64748B]">Loading subscription details...</div>
        ) : !sub ? (
          <div className="ex-card p-6 text-xs text-[#64748B]">No active subscription record found.</div>
        ) : (
          <>
            <div className="ex-card p-6 grid sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[#64748B]">Current Plan</span>
                <div className="text-lg font-bold text-[#24465F] mt-1">{sub.plan.name} ({sub.plan.code})</div>
              </div>
              <div>
                <span className="text-[#64748B]">Subscription # / Status</span>
                <div className="text-sm font-semibold mt-1">{sub.subscriptionNumber} • {sub.status}</div>
              </div>
              <div>
                <span className="text-[#64748B]">Price</span>
                <div className="text-lg font-bold text-[#287D64] mt-1">₹{(sub.plan.pricePaise / 100).toLocaleString('en-IN')} / {sub.plan.billingInterval}</div>
              </div>
            </div>

            <div className="grid sm:grid-cols-4 gap-4 text-xs">
              <div className="ex-card p-4">Active Staff: <strong className="block text-lg text-[#24465F]">{data?.usage.activeStaff} / {sub.plan.maxActiveStaff}</strong></div>
              <div className="ex-card p-4">Active Branches: <strong className="block text-lg text-[#24465F]">{data?.usage.activeBranches} / {sub.plan.maxActiveBranches}</strong></div>
              <div className="ex-card p-4">Active Warehouses: <strong className="block text-lg text-[#24465F]">{data?.usage.activeWarehouses} / {sub.plan.maxActiveWarehouses}</strong></div>
              <div className="ex-card p-4">Active Products: <strong className="block text-lg text-[#24465F]">{data?.usage.activeProducts} / {sub.plan.maxActiveProducts}</strong></div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
