'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ArrowRight } from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface Plan {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  pricePaise: number;
  billingInterval: string;
  maxActiveStaff: number;
  maxActiveBranches: number;
  maxActiveWarehouses: number;
  maxActiveProducts: number;
  aiEnabled: boolean;
}

export function PricingSection() {
  const { data: plans, isLoading } = useQuery({
    queryKey: ['public-plans'],
    queryFn: () => apiFetch<Plan[]>('/public/plans'),
  });

  return (
    <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
      <div className="text-center max-w-2xl mx-auto mb-12 space-y-2">
        <h2 className="font-display text-3xl lg:text-4xl font-bold text-[#202C36]">
          Transparent Subscription Plans
        </h2>
        <p className="text-sm text-[#64748B]">
          Live platform plans configured for independent organizations.
        </p>
      </div>

      {isLoading ? (
        <div className="grid md:grid-cols-3 gap-6">
          {[1, 2].map((i) => (
            <div key={i} className="ex-card p-6 h-56 animate-pulse bg-[#EFEADF]/60" />
          ))}
        </div>
      ) : !plans || plans.length === 0 ? (
        <div className="ex-card p-8 text-center text-sm text-[#64748B]">
          No active subscription plans are currently published.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6 justify-center">
          {plans.map((plan) => (
            <div key={plan.id} className="ex-card p-7 flex flex-col justify-between space-y-6 hover:shadow-md transition-shadow">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#E4F1E9] text-[#287D64]">
                    {plan.code}
                  </span>
                  <span className="text-xs text-[#64748B]">{plan.billingInterval}</span>
                </div>
                <h3 className="text-xl font-bold text-[#202C36]">{plan.name}</h3>
                {plan.description && <p className="text-xs text-[#64748B]">{plan.description}</p>}
                <div className="pt-2">
                  <span className="text-3xl font-bold text-[#24465F]">
                    ₹{(plan.pricePaise / 100).toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs text-[#64748B]">
                    {plan.pricePaise === 0 ? ' / demo' : ` / ${plan.billingInterval.toLowerCase()}`}
                  </span>
                </div>
                <ul className="space-y-2 pt-3 text-xs text-[#202C36]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> Up to {plan.maxActiveStaff} active staff
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> Up to {plan.maxActiveBranches} branches & {plan.maxActiveWarehouses} warehouses
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> Up to {plan.maxActiveProducts} products / SKUs
                  </li>
                  {plan.aiEnabled && (
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[#287D64]" /> AI Assistant & Replenishment Agent
                    </li>
                  )}
                </ul>
              </div>
              <Link
                href={`/register-company?planId=${plan.id}`}
                className="ex-btn-primary w-full py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                Register with {plan.name} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
