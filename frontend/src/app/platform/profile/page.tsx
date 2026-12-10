'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell, CurrentUser } from '@/components/AppShell';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

export default function PlatformProfilePage() {
  const qc = useQueryClient();
  const { data: user } = useQuery({
    queryKey: QUERY_KEYS.me,
    queryFn: () => apiFetch<CurrentUser>('/auth/me'),
  });
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');

  React.useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone || '');
    }
  }, [user]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone: phone || null }),
      });
      toast.success('Profile updated.');
      qc.invalidateQueries({ queryKey: QUERY_KEYS.me });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Update failed.');
    }
  }

  return (
    <AppShell title="My Profile">
      <form onSubmit={handleSave} className="ex-card p-6 max-w-lg space-y-4 text-xs">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">Platform Super Administrator Profile</h2>
        <div>
          <label className="block font-medium mb-1">Full Name</label>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Email Address</label>
          <input readOnly value={user?.email || ''} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Employee Code</label>
          <input readOnly value={user?.employeeCode || ''} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Phone Number</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
        </div>
        <button type="submit" className="ex-btn-primary px-5 py-2 font-semibold">Save Profile</button>
      </form>
    </AppShell>
  );
}
