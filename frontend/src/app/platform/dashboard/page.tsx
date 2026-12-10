'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { Building2, CheckCircle2, Clock, CreditCard, ShieldAlert, Users, Plus, ArrowRight } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface PlatformDashboardData {
  kpis: {
    totalCompanies: number;
    activeCompanies: number;
    pendingRegistrations: number;
    suspendedCompanies: number;
    totalOrgUsers: number;
    activeSubscriptions: number;
    monthlyPlatformRevenuePaise: number;
    outstandingPlatformPaymentsPaise: number;
  };
  charts: {
    registrationsByMonth: Array<{ month: string; count: number }>;
    companiesByIndustry: Array<{ industry: string; count: number }>;
    companiesByStatus: Array<{ status: string; count: number }>;
    subscriptionDistribution: Array<{ plan: string; count: number }>;
    platformRevenueTrend: Array<{ month: string; amountInr: number }>;
  };
  recentRegistrations: Array<{
    id: string;
    registrationRef: string;
    companyName: string;
    industry: string;
    status: string;
    createdAt: string;
  }>;
  pendingRequests: Array<{
    id: string;
    registrationRef: string;
    companyName: string;
    adminEmail: string;
    createdAt: string;
  }>;
  recentlyActivated: Array<{
    id: string;
    code: string;
    name: string;
    industry: string;
    activationDate: string | null;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    entityType: string;
    entityReference: string | null;
    actorEmail: string | null;
    createdAt: string;
  }>;
  integrationHealth: Record<string, string>;
}

const COLORS = ['#24465F', '#287D64', '#C5A46D', '#64748B', '#1C374B'];

export default function PlatformDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['platform-dashboard'],
    queryFn: () => apiFetch<PlatformDashboardData>('/platform/dashboard'),
  });

  const kpis = data?.kpis;
  const kpiCards = [
    { label: 'Total Registered Companies', value: kpis?.totalCompanies ?? 0, href: '/platform/companies', icon: Building2 },
    { label: 'Active Companies', value: kpis?.activeCompanies ?? 0, href: '/platform/companies?status=ACTIVE', icon: CheckCircle2 },
    { label: 'Pending Registration Requests', value: kpis?.pendingRegistrations ?? 0, href: '/platform/registrations', icon: Clock },
    { label: 'Suspended Companies', value: kpis?.suspendedCompanies ?? 0, href: '/platform/companies?status=SUSPENDED', icon: ShieldAlert },
    { label: 'Total Organization Users', value: kpis?.totalOrgUsers ?? 0, href: '/platform/users', icon: Users },
    { label: 'Active Subscriptions', value: kpis?.activeSubscriptions ?? 0, href: '/platform/subscriptions', icon: CreditCard },
    {
      label: 'Monthly Platform Revenue',
      value: `₹${((kpis?.monthlyPlatformRevenuePaise ?? 0) / 100).toLocaleString('en-IN')}`,
      href: '/platform/billing',
      icon: CreditCard,
    },
    {
      label: 'Outstanding Platform Payments',
      value: `₹${((kpis?.outstandingPlatformPaymentsPaise ?? 0) / 100).toLocaleString('en-IN')}`,
      href: '/platform/billing',
      icon: Clock,
    },
  ];

  return (
    <AppShell title="Platform Dashboard">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#202C36]">SaaS Platform Overview</h2>
            <p className="text-xs text-[#64748B]">Real-time multi-tenant company registrations, subscriptions, and platform health.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/platform/registrations" className="ex-btn-emerald px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
              Review Registrations <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link href="/platform/companies?create=1" className="ex-btn-primary px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Add Company
            </Link>
            <Link href="/platform/plans" className="px-3.5 py-2 text-xs font-semibold border border-[#E4E0D6] bg-white rounded-lg text-[#24465F]">
              Create Subscription Plan
            </Link>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpiCards.map((c) => {
            const Icon = c.icon;
            return (
              <Link key={c.label} href={c.href} className="ex-card p-4 hover:shadow-md transition-shadow flex items-start justify-between">
                <div>
                  <p className="text-xs text-[#64748B]">{c.label}</p>
                  <p className="text-2xl font-bold text-[#24465F] mt-1">{isLoading ? '—' : c.value}</p>
                </div>
                <div className="p-2 rounded-lg bg-[#EFEADF] text-[#24465F]">
                  <Icon className="h-4 w-4" />
                </div>
              </Link>
            );
          })}
        </div>

        {/* Charts */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="ex-card p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#202C36]">Companies by Industry</h3>
            {data?.charts.companiesByIndustry.length ? (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.companiesByIndustry}>
                    <XAxis dataKey="industry" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#24465F" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-[#64748B] py-12 text-center">No data available</p>
            )}
          </div>

          <div className="ex-card p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#202C36]">Subscription Distribution</h3>
            {data?.charts.subscriptionDistribution.length ? (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.charts.subscriptionDistribution} dataKey="count" nameKey="plan" cx="50%" cy="50%" outerRadius={75} label>
                      {data.charts.subscriptionDistribution.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-[#64748B] py-12 text-center">No data available</p>
            )}
          </div>
        </div>

        {/* Operational Lists */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="ex-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#202C36]">Pending Approval Requests</h3>
              <Link href="/platform/registrations" className="text-xs text-[#24465F] font-medium hover:underline">
                View All
              </Link>
            </div>
            {!data?.pendingRequests.length ? (
              <p className="text-xs text-[#64748B] py-6 text-center">No pending company registration requests.</p>
            ) : (
              <div className="divide-y divide-[#E4E0D6]">
                {data.pendingRequests.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-[#24465F]">{r.registrationRef}</span> — {r.companyName}
                      <p className="text-[#64748B]">{r.adminEmail}</p>
                    </div>
                    <Link href="/platform/registrations" className="px-2.5 py-1 rounded bg-[#E4F1E9] text-[#287D64] font-medium">
                      Review
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ex-card p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#202C36]">Integration Health Summary</h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {Object.entries(data?.integrationHealth || {}).map(([k, v]) => (
                <div key={k} className="p-2.5 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6] flex items-center justify-between">
                  <span className="capitalize text-[#64748B]">{k.replace(/([A-Z])/g, ' $1')}</span>
                  <span className={`font-semibold ${v === 'CONNECTED' || v === 'CONFIGURED' ? 'text-[#287D64]' : 'text-[#991B1B]'}`}>
                    {v}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
