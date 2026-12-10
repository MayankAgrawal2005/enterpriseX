'use client';

import React, { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface CompanyDetail {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  industry: string;
  email: string;
  phone: string;
  addressLine1: string;
  city: string;
  state: string;
  pinCode: string;
  country: string;
  lifecycleStatus: string;
  activationDate: string | null;
  createdAt: string;
  subscription?: { plan: { name: string; code: string; pricePaise: number }; status: string } | null;
  users: Array<{ id: string; employeeCode: string; fullName: string; email: string; phone: string | null; accountStatus: string; invitationStatus: string }>;
  _count: { branches: number; departments: number; warehouses: number; users: number; products: number };
  platformActivity: Array<{ id: string; action: string; actorEmail: string | null; createdAt: string }>;
}

export default function PlatformCompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<'overview' | 'admin' | 'subscription' | 'usage' | 'activity'>('overview');

  const { data: company, isLoading } = useQuery({
    queryKey: ['platform-company', id],
    queryFn: () => apiFetch<CompanyDetail>(`/platform/companies/${id}`),
  });

  return (
    <AppShell title={company ? `${company.name} (${company.code})` : 'Company Details'}>
      <div className="space-y-5">
        <Link href="/platform/companies" className="inline-flex items-center gap-1.5 text-xs font-medium text-[#24465F] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Companies
        </Link>

        <div className="flex flex-wrap gap-2 border-b border-[#E4E0D6] pb-2">
          {(['overview', 'admin', 'subscription', 'usage', 'activity'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                tab === t ? 'bg-[#24465F] text-white' : 'bg-white border border-[#E4E0D6] text-[#202C36]'
              }`}
            >
              {t === 'admin' ? 'Company Administrator' : t}
            </button>
          ))}
        </div>

        {isLoading || !company ? (
          <div className="ex-card p-6 text-xs text-[#64748B]">Loading company details...</div>
        ) : (
          <div className="ex-card p-6 text-xs space-y-4">
            {tab === 'overview' && (
              <div className="grid sm:grid-cols-2 gap-4">
                <div><span className="text-[#64748B]">Company Name:</span> <strong className="block text-sm">{company.name}</strong></div>
                <div><span className="text-[#64748B]">Company Code:</span> <strong className="block text-sm">{company.code}</strong></div>
                <div><span className="text-[#64748B]">Industry:</span> <strong className="block">{company.industry}</strong></div>
                <div><span className="text-[#64748B]">Status:</span> <strong className="block">{company.lifecycleStatus}</strong></div>
                <div><span className="text-[#64748B]">Contact:</span> <strong className="block">{company.email} / {company.phone}</strong></div>
                <div><span className="text-[#64748B]">Address:</span> <strong className="block">{company.addressLine1}, {company.city}, {company.state} {company.pinCode}</strong></div>
              </div>
            )}
            {tab === 'admin' && (
              <div className="space-y-2">
                {company.users.map((u) => (
                  <div key={u.id} className="p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6]">
                    <div className="font-semibold">{u.fullName} ({u.employeeCode})</div>
                    <div className="text-[#64748B]">{u.email} • Account: {u.accountStatus} • Invite: {u.invitationStatus}</div>
                  </div>
                ))}
              </div>
            )}
            {tab === 'subscription' && (
              <div>
                <p>Plan: <strong>{company.subscription?.plan.name || 'None'}</strong></p>
                <p>Status: <strong>{company.subscription?.status || '—'}</strong></p>
              </div>
            )}
            {tab === 'usage' && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded bg-[#F7F4EB]">Branches: <strong>{company._count.branches}</strong></div>
                <div className="p-3 rounded bg-[#F7F4EB]">Departments: <strong>{company._count.departments}</strong></div>
                <div className="p-3 rounded bg-[#F7F4EB]">Warehouses: <strong>{company._count.warehouses}</strong></div>
                <div className="p-3 rounded bg-[#F7F4EB]">Staff: <strong>{company._count.users}</strong></div>
                <div className="p-3 rounded bg-[#F7F4EB]">Products: <strong>{company._count.products}</strong></div>
              </div>
            )}
            {tab === 'activity' && (
              <div className="divide-y divide-[#E4E0D6]">
                {company.platformActivity.map((a) => (
                  <div key={a.id} className="py-2 flex justify-between">
                    <span><strong>{a.action}</strong> ({a.actorEmail || 'system'})</span>
                    <span className="text-[#64748B]">{new Date(a.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
