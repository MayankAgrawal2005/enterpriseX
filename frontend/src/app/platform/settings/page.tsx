'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  supportPhone: string | null;
  requireManualApproval: boolean;
  companyRegistrationEnabled: boolean;
}

export default function PlatformSettingsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['platform-settings'],
    queryFn: () => apiFetch<PlatformSettings>('/platform/settings'),
  });

  const [form, setForm] = useState({
    platformName: 'EnterpriseX',
    supportEmail: 'support@enterprisex.local',
    supportPhone: '',
    requireManualApproval: true,
    companyRegistrationEnabled: true,
  });

  useEffect(() => {
    if (data) {
      setForm({
        platformName: data.platformName,
        supportEmail: data.supportEmail,
        supportPhone: data.supportPhone || '',
        requireManualApproval: data.requireManualApproval,
        companyRegistrationEnabled: data.companyRegistrationEnabled,
      });
    }
  }, [data]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/platform/settings', {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      toast.success('Platform settings saved.');
      qc.invalidateQueries({ queryKey: ['platform-settings'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Save failed.');
    }
  }

  return (
    <AppShell title="Platform Settings">
      <form onSubmit={handleSave} className="ex-card p-6 max-w-xl space-y-4 text-xs">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">Platform Settings</h2>
        <div>
          <label className="block font-medium mb-1">Platform Name</label>
          <input value={form.platformName} onChange={(e) => setForm({ ...form, platformName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Support Email</label>
          <input type="email" value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Support Phone</label>
          <input value={form.supportPhone} onChange={(e) => setForm({ ...form, supportPhone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.companyRegistrationEnabled} onChange={(e) => setForm({ ...form, companyRegistrationEnabled: e.target.checked })} />
          <span>Allow Public Company Registration</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.requireManualApproval} onChange={(e) => setForm({ ...form, requireManualApproval: e.target.checked })} />
          <span>Require Platform Super Admin Manual Approval</span>
        </label>
        <button type="submit" className="ex-btn-primary px-5 py-2 font-semibold">Save Settings</button>
      </form>
    </AppShell>
  );
}
