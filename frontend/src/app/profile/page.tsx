'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ROLE_DISPLAY_NAMES } from '@enterprisex/shared';
import { AppShell, CurrentUser } from '@/components/AppShell';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const { data: user } = useQuery({
    queryKey: QUERY_KEYS.me,
    queryFn: () => apiFetch<CurrentUser>('/auth/me'),
  });
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone || '');
    }
  }, [user]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone }),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.me });
      toast.success('Profile updated.');
    } catch {
      toast.error('Failed to update profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="My Profile">
      <div className="max-w-3xl space-y-6">
        <div className="ex-card p-6">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold">Staff Profile</h2>
            <Link href="/settings/security" className="text-xs font-medium text-[#24465F] hover:underline">
              Change Password →
            </Link>
          </div>
          <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone Number</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1 text-[#64748B]">Email Address</label>
              <input value={user?.email || ''} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1 text-[#64748B]">Employee Code</label>
              <input value={user?.employeeCode || ''} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1 text-[#64748B]">Role</label>
              <input value={user ? ROLE_DISPLAY_NAMES[user.role] : ''} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1 text-[#64748B]">Organization</label>
              <input value={user?.organization?.name || ''} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1 text-[#64748B]">Branch</label>
              <input value={user?.primaryBranch?.name || 'All'} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1 text-[#64748B]">Department</label>
              <input value={user?.primaryDepartment?.name || 'All'} readOnly className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm" />
            </div>
            <div className="sm:col-span-2 pt-2">
              <button disabled={saving} className="ex-btn-primary px-5 py-2 text-sm font-medium">
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
