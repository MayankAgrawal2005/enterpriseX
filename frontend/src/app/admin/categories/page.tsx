'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

export default function CategoriesPage() {
  const qc = useQueryClient();
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.categories,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string; status: string }>>('/admin/categories'),
  });
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/admin/categories', { method: 'POST', body: JSON.stringify({ name, code }) });
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.categories });
    toast.success('Category added.');
    setName('');
    setCode('');
  }

  return (
    <AppShell title="Product Categories">
      <div className="space-y-4 max-w-3xl">
        <form onSubmit={add} className="ex-card p-4 flex flex-wrap gap-3">
          <input placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
          <input placeholder="Category Name" value={name} onChange={(e) => setName(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm flex-1" required />
          <button className="ex-btn-primary px-4 py-2 text-sm font-medium">Add Category</button>
        </form>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Code</th><th className="p-3">Name</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {items.map((c) => (
                <tr key={c.id}><td className="p-3 font-medium">{c.code}</td><td className="p-3">{c.name}</td><td className="p-3"><StatusPill status={c.status} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
