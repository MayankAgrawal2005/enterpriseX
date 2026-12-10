'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface CustomerItem {
  id: string;
  code: string;
  name: string;
  customerType: string;
  email: string;
  phone: string;
  outstandingReceivablePaise: number;
  status: string;
}

export default function CustomersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '', billingAddress1: '', billingCity: '', billingState: '', billingPinCode: '' });

  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.customers, search],
    queryFn: () => apiFetch<PaginatedResult<CustomerItem>>(`/master/customers?search=${encodeURIComponent(search)}`),
  });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/master/customers', { method: 'POST', body: JSON.stringify({ ...form, sameAsBilling: true }) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.customers });
      toast.success('Customer created.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create customer.');
    }
  }

  return (
    <AppShell title="Customers">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers..." className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72" />
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Add Customer</button>
        </div>

        {showAdd && (
          <form onSubmit={create} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Customer Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Billing Address" value={form.billingAddress1} onChange={(e) => setForm({ ...form, billingAddress1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="City" value={form.billingCity} onChange={(e) => setForm({ ...form, billingCity: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="State" value={form.billingState} onChange={(e) => setForm({ ...form, billingState: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="PIN Code" value={form.billingPinCode} onChange={(e) => setForm({ ...form, billingPinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium sm:col-span-3 w-fit">Save Customer</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Code</th><th className="p-3">Customer Name</th><th className="p-3">Type</th><th className="p-3">Email</th><th className="p-3">Phone</th><th className="p-3">Receivable</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-medium">{c.code}</td>
                  <td className="p-3">{c.name}</td>
                  <td className="p-3">{c.customerType}</td>
                  <td className="p-3">{c.email}</td>
                  <td className="p-3">{c.phone}</td>
                  <td className="p-3">{formatINR(c.outstandingReceivablePaise)}</td>
                  <td className="p-3"><StatusPill status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
