'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  pricePaise: number;
  billingInterval: string;
  maxActiveStaff: number;
  maxActiveBranches: number;
  maxActiveWarehouses: number;
  maxActiveProducts: number;
  status: string;
  _count?: { subscriptions: number };
}

export default function PlatformPlansPage() {
  const qc = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    description: '',
    priceInr: '0',
    billingInterval: 'MONTHLY',
    maxActiveStaff: '25',
    maxActiveBranches: '10',
    maxActiveWarehouses: '10',
    maxActiveProducts: '500',
  });

  const { data: plans, isLoading } = useQuery({
    queryKey: ['platform-plans'],
    queryFn: () => apiFetch<Plan[]>('/platform/plans'),
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/platform/plans', {
        method: 'POST',
        body: JSON.stringify({
          code: form.code,
          name: form.name,
          description: form.description || undefined,
          pricePaise: Math.round(Number(form.priceInr) * 100),
          billingInterval: form.billingInterval,
          maxActiveStaff: Number(form.maxActiveStaff),
          maxActiveBranches: Number(form.maxActiveBranches),
          maxActiveWarehouses: Number(form.maxActiveWarehouses),
          maxActiveProducts: Number(form.maxActiveProducts),
        }),
      });
      toast.success('Subscription plan created.');
      setShowAdd(false);
      qc.invalidateQueries({ queryKey: ['platform-plans'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create plan.');
    }
  }

  return (
    <AppShell title="Subscription Plans">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#202C36]">Subscription Plans</h2>
            <p className="text-xs text-[#64748B]">Configure SaaS plans and resource quotas.</p>
          </div>
          <button onClick={() => setShowAdd(true)} className="ex-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Create Plan
          </button>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {isLoading ? (
            <div className="ex-card p-6 text-xs text-[#64748B]">Loading plans...</div>
          ) : (
            plans?.map((p) => (
              <div key={p.id} className="ex-card p-5 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="px-2 py-0.5 rounded bg-[#E4F1E9] text-[#287D64] font-semibold">{p.code}</span>
                  <span className="text-[#64748B]">{p.billingInterval}</span>
                </div>
                <h3 className="text-base font-bold text-[#202C36]">{p.name}</h3>
                <p className="text-xl font-bold text-[#24465F]">₹{(p.pricePaise / 100).toLocaleString('en-IN')}</p>
                <p className="text-[#64748B]">Staff: {p.maxActiveStaff} • Branches: {p.maxActiveBranches} • Warehouses: {p.maxActiveWarehouses} • Products: {p.maxActiveProducts}</p>
                <p className="text-[#64748B]">Active Subscriptions: {p._count?.subscriptions ?? 0}</p>
              </div>
            ))
          )}
        </div>

        {showAdd && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleCreate} className="ex-card p-6 max-w-md w-full space-y-3 text-xs">
              <h3 className="text-base font-bold text-[#24465F]">Create Subscription Plan</h3>
              <input required placeholder="Plan Code (e.g. GROWTH)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input required placeholder="Plan Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input type="number" min="0" placeholder="Price (INR)" value={form.priceInr} onChange={(e) => setForm({ ...form, priceInr: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <select value={form.billingInterval} onChange={(e) => setForm({ ...form, billingInterval: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                <option value="FREE">FREE</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="YEARLY">YEARLY</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min="1" placeholder="Max Staff" value={form.maxActiveStaff} onChange={(e) => setForm({ ...form, maxActiveStaff: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input type="number" min="1" placeholder="Max Branches" value={form.maxActiveBranches} onChange={(e) => setForm({ ...form, maxActiveBranches: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input type="number" min="1" placeholder="Max Warehouses" value={form.maxActiveWarehouses} onChange={(e) => setForm({ ...form, maxActiveWarehouses: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
                <input type="number" min="1" placeholder="Max Products" value={form.maxActiveProducts} onChange={(e) => setForm({ ...form, maxActiveProducts: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 border border-[#E4E0D6] rounded-lg">Cancel</button>
                <button type="submit" className="ex-btn-primary px-4 py-2 font-semibold">Save Plan</button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
