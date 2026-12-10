'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface UserRow {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  role: string;
  accountStatus: string;
  invitationStatus: string;
  organization: { code: string; name: string } | null;
}

export default function PlatformUsersPage() {
  const [search, setSearch] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['platform-users', search],
    queryFn: () =>
      apiFetch<{ items: UserRow[] }>(`/platform/users?limit=50&search=${encodeURIComponent(search)}`),
  });

  return (
    <AppShell title="All Users">
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#202C36]">All Organization Users</h2>
        <div className="ex-card p-3 flex items-center gap-2">
          <Search className="h-4 w-4 text-[#64748B]" />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-transparent text-xs w-full focus:outline-none"
          />
        </div>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Company</th>
                <th className="p-3">Code</th>
                <th className="p-3">Name</th>
                <th className="p-3">Email</th>
                <th className="p-3">Role</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !data?.items?.length ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No data available</td></tr>
              ) : (
                data.items.map((u) => (
                  <tr key={u.id}>
                    <td className="p-3 font-medium">{u.organization?.name} ({u.organization?.code})</td>
                    <td className="p-3">{u.employeeCode}</td>
                    <td className="p-3">{u.fullName}</td>
                    <td className="p-3 text-[#64748B]">{u.email}</td>
                    <td className="p-3">{u.role}</td>
                    <td className="p-3">{u.accountStatus}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
