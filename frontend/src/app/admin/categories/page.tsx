'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Loader2, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface CategoryRow {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  status: string;
}

export default function CategoriesPage() {
  const qc = useQueryClient();
  const { data: items = [], isLoading } = useQuery({
    queryKey: QUERY_KEYS.categories,
    queryFn: () => apiFetch<CategoryRow[]>('/admin/categories'),
  });
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/admin/categories/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, code, description: description || null }),
        });
        toast.success('Category updated.');
        setEditing(null);
      } else {
        await apiFetch('/admin/categories', {
          method: 'POST',
          body: JSON.stringify({ name, code, description: description || undefined }),
        });
        toast.success('Category added.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.categories });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setName('');
      setCode('');
      setDescription('');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save category.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(c: CategoryRow) {
    const nextStatus = c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiFetch(`/admin/categories/${c.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.categories });
      toast.success(`Category ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Status update failed.');
    }
  }

  async function deleteCat(c: CategoryRow) {
    if (!confirm(`Delete unused category ${c.code} — ${c.name}?`)) return;
    try {
      await apiFetch(`/admin/categories/${c.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.categories });
      toast.success('Category deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete category.');
    }
  }

  return (
    <AppShell title="Product Categories">
      <div className="space-y-4 max-w-4xl">
        <form onSubmit={submit} className="ex-card p-4 grid sm:grid-cols-4 gap-3 text-xs">
          <input placeholder="Category Code *" value={code} onChange={(e) => setCode(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
          <input placeholder="Category Name *" value={name} onChange={(e) => setName(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
          <input placeholder="Description (Optional)" value={description} onChange={(e) => setDescription(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
          <div className="flex gap-2">
            <button disabled={saving} className="ex-btn-primary px-4 py-2 font-semibold inline-flex items-center gap-1.5 flex-1 justify-center">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editing ? 'Update' : 'Add Category'}
            </button>
            {editing && (
              <button type="button" onClick={() => { setEditing(null); setName(''); setCode(''); setDescription(''); }} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
                Cancel
              </button>
            )}
          </div>
        </form>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Code</th><th className="p-3">Name</th><th className="p-3">Description</th><th className="p-3">Status</th><th className="p-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">Loading categories...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-[#64748B]">No categories available.</td></tr>
              ) : (
                items.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{c.code}</td>
                    <td className="p-3">{c.name}</td>
                    <td className="p-3 text-xs text-[#64748B]">{c.description || '—'}</td>
                    <td className="p-3"><StatusPill status={c.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => { setEditing(c); setCode(c.code); setName(c.name); setDescription(c.description || ''); }} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => toggleStatus(c)} className="inline-flex items-center gap-1 text-[#64748B] hover:underline">
                        <Power className="h-3.5 w-3.5" /> {c.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                      </button>
                      <button onClick={() => deleteCat(c)} className="inline-flex items-center gap-1 text-[#991B1B] hover:underline">
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </td>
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
