'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface Org {
  id: string;
  name: string;
  legalName: string;
  code: string;
  email: string;
  phone: string;
  gstin: string | null;
  pan: string | null;
  addressLine1: string;
  city: string;
  state: string;
  pinCode: string;
  country: string;
  baseCurrency: string;
  timezone: string;
}

export default function OrganizationPage() {
  const qc = useQueryClient();
  const { data: org } = useQuery({
    queryKey: ['admin', 'organization'],
    queryFn: () => apiFetch<Org>('/admin/organization'),
  });
  const [form, setForm] = useState<Partial<Org>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (org) setForm(org);
  }, [org]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/admin/organization', {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name,
          legalName: form.legalName,
          email: form.email,
          phone: form.phone,
          gstin: form.gstin,
          pan: form.pan,
          addressLine1: form.addressLine1,
          city: form.city,
          state: form.state,
          pinCode: form.pinCode,
        }),
      });
      await qc.invalidateQueries({ queryKey: ['admin', 'organization'] });
      toast.success('Organization saved.');
    } catch {
      toast.error('Failed to save organization.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="Organization">
      <div className="ex-card p-6 max-w-4xl">
        <h2 className="text-base font-semibold mb-4">Organization Profile</h2>
        <form onSubmit={save} className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Organization Name</label>
            <input value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Legal Name</label>
            <input value={form.legalName || ''} onChange={(e) => setForm({ ...form, legalName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Business Email</label>
            <input value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Business Phone</label>
            <input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">City</label>
            <input value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">State</label>
            <input value={form.state || ''} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Base Currency</label>
            <input value={form.baseCurrency || 'INR'} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Timezone</label>
            <input value={form.timezone || 'Asia/Kolkata'} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
          </div>
          <div className="sm:col-span-2 pt-2">
            <button disabled={saving} className="ex-btn-primary px-5 py-2 text-sm font-medium">
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
