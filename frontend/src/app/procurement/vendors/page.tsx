'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface VendorItem {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  email: string;
  phone: string;
  paymentTerms: string;
  outstandingPayablePaise: number;
  status: string;
}

export default function VendorsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', contactPerson: '', email: '', phone: '', addressLine1: '', city: '', state: '', pinCode: '' });

  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.vendors, search],
    queryFn: () => apiFetch<PaginatedResult<VendorItem>>(`/master/vendors?search=${encodeURIComponent(search)}`),
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/master/vendors', { method: 'POST', body: JSON.stringify(form) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors });
      toast.success('Vendor created.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create vendor.');
    }
  }

  async function toggleArchive(v: VendorItem) {
    await apiFetch(`/master/vendors/${v.id}/${v.status === 'ACTIVE' ? 'archive' : 'restore'}`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors });
    toast.success(v.status === 'ACTIVE' ? 'Vendor archived.' : 'Vendor restored.');
  }

  return (
    <AppShell title="Vendors">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendors..." className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72" />
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Add Vendor</button>
        </div>

        {showAdd && (
          <form onSubmit={handleCreate} className="ex-card p-5 grid sm:grid-cols-3 gap-3">
            <input placeholder="Vendor Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
            <input type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Address Line 1" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="PIN Code" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium sm:col-span-3 w-fit">Save Vendor</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Vendor Code</th>
                <th className="p-3">Vendor Name</th>
                <th className="p-3">Contact</th>
                <th className="p-3">Email</th>
                <th className="p-3">Payment Terms</th>
                <th className="p-3">Outstanding</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((v) => (
                <tr key={v.id}>
                  <td className="p-3 font-medium">{v.code}</td>
                  <td className="p-3">{v.name}</td>
                  <td className="p-3">{v.contactPerson || '-'}</td>
                  <td className="p-3">{v.email}</td>
                  <td className="p-3">{v.paymentTerms}</td>
                  <td className="p-3">{formatINR(v.outstandingPayablePaise)}</td>
                  <td className="p-3"><StatusPill status={v.status} /></td>
                  <td className="p-3 text-xs">
                    <button onClick={() => toggleArchive(v)} className="text-[#24465F] hover:underline">
                      {v.status === 'ACTIVE' ? 'Archive' : 'Restore'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
