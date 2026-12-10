'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Eye, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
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
  city: string;
  state: string;
  paymentTerms: string;
  bankAccountMasked?: string | null;
  outstandingPayablePaise: number;
  status: string;
}

interface VendorDetail extends VendorItem {
  addressLine1: string;
  addressLine2?: string | null;
  pinCode: string;
  country: string;
  gstin?: string | null;
  pan?: string | null;
  creditLimitPaise?: number | null;
  notes?: string | null;
  bankName?: string | null;
  bankAccountHolder?: string | null;
  bankIfsc?: string | null;
  purchaseOrders?: Array<{ id: string; poNumber: string; grandTotalPaise: number; status: string; orderDate: string }>;
  vendorInvoices?: Array<{ id: string; internalNumber: string; grandTotalPaise: number; outstandingPaise: number; status: string }>;
}

const PAYMENT_TERMS_LABELS: Record<string, string> = {
  IMMEDIATE: 'Immediate',
  NET_15: 'Net 15 Days',
  NET_30: 'Net 30 Days',
  NET_45: 'Net 45 Days',
  NET_60: 'Net 60 Days',
};

export default function VendorsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewVendorId, setViewVendorId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    contactPerson: '',
    email: '',
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    pinCode: '',
    country: 'India',
    gstin: '',
    pan: '',
    paymentTerms: 'NET_30',
    creditLimitInr: '',
    bankName: '',
    bankAccountHolder: '',
    bankAccountNumber: '',
    bankIfsc: '',
    notes: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.vendors, search],
    queryFn: () => apiFetch<PaginatedResult<VendorItem>>(`/master/vendors?search=${encodeURIComponent(search)}`),
  });

  const { data: vendorDetail } = useQuery({
    queryKey: ['vendor-detail', viewVendorId],
    queryFn: () => apiFetch<VendorDetail>(`/master/vendors/${viewVendorId}`),
    enabled: Boolean(viewVendorId),
  });

  function resetForm() {
    setForm({
      name: '', contactPerson: '', email: '', phone: '', addressLine1: '', addressLine2: '',
      city: '', state: '', pinCode: '', country: 'India', gstin: '', pan: '',
      paymentTerms: 'NET_30', creditLimitInr: '', bankName: '', bankAccountHolder: '',
      bankAccountNumber: '', bankIfsc: '', notes: '',
    });
  }

  async function openEdit(v: VendorItem) {
    try {
      const full = await apiFetch<VendorDetail>(`/master/vendors/${v.id}`);
      setEditingId(v.id);
      setShowForm(true);
      setForm({
        name: full.name,
        contactPerson: full.contactPerson || '',
        email: full.email,
        phone: full.phone,
        addressLine1: full.addressLine1 || '',
        addressLine2: full.addressLine2 || '',
        city: full.city || '',
        state: full.state || '',
        pinCode: full.pinCode || '',
        country: full.country || 'India',
        gstin: full.gstin || '',
        pan: full.pan || '',
        paymentTerms: full.paymentTerms || 'NET_30',
        creditLimitInr: full.creditLimitPaise ? String(full.creditLimitPaise / 100) : '',
        bankName: full.bankName || '',
        bankAccountHolder: full.bankAccountHolder || '',
        bankAccountNumber: '',
        bankIfsc: full.bankIfsc || '',
        notes: full.notes || '',
      });
    } catch {
      toast.error('Failed to load vendor details.');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        contactPerson: form.contactPerson || undefined,
        email: form.email,
        phone: form.phone,
        addressLine1: form.addressLine1,
        addressLine2: form.addressLine2 || undefined,
        city: form.city,
        state: form.state,
        pinCode: form.pinCode,
        country: form.country || 'India',
        gstin: form.gstin || null,
        pan: form.pan || null,
        paymentTerms: form.paymentTerms,
        creditLimitPaise: form.creditLimitInr.trim() ? rupeesToPaise(form.creditLimitInr) : null,
        bankName: form.bankName || null,
        bankAccountHolder: form.bankAccountHolder || null,
        ...(form.bankAccountNumber.trim() ? { bankAccountNumber: form.bankAccountNumber.trim() } : {}),
        bankIfsc: form.bankIfsc || null,
        notes: form.notes || null,
      };
      if (editingId) {
        await apiFetch(`/master/vendors/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) });
        toast.success('Vendor updated.');
      } else {
        await apiFetch('/master/vendors', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Vendor created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setShowForm(false);
      setEditingId(null);
      resetForm();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save vendor.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchive(v: VendorItem) {
    await apiFetch(`/master/vendors/${v.id}/${v.status === 'ACTIVE' ? 'archive' : 'restore'}`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors });
    toast.success(v.status === 'ACTIVE' ? 'Vendor archived.' : 'Vendor restored.');
  }

  async function deleteVendor(v: VendorItem) {
    if (!confirm(`Delete unused vendor ${v.code} — ${v.name}?`)) return;
    try {
      await apiFetch(`/master/vendors/${v.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendors });
      toast.success('Vendor deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete vendor.');
    }
  }

  return (
    <AppShell title="Vendors">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendors..." className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72" />
          <button
            onClick={() => { setEditingId(null); resetForm(); setShowForm(!showForm); }}
            className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="h-4 w-4" /> Add Vendor
          </button>
        </div>

        {showForm && (
          <form onSubmit={handleSave} className="ex-card p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-[#24465F]">{editingId ? 'Edit Vendor' : 'Add New Vendor'}</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <input placeholder="Vendor Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="Contact Person" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input type="email" placeholder="Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="Phone *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <select value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
                {Object.entries(PAYMENT_TERMS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
              <input type="number" min="0" placeholder="Credit Limit (INR, Optional)" value={form.creditLimitInr} onChange={(e) => setForm({ ...form, creditLimitInr: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="Address Line 1 *" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="Address Line 2 (Optional)" value={form.addressLine2} onChange={(e) => setForm({ ...form, addressLine2: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="City *" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="State *" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="PIN Code *" value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="GSTIN (Optional)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="PAN (Optional)" value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="Bank Name (Optional)" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="Account Holder (Optional)" value={form.bankAccountHolder} onChange={(e) => setForm({ ...form, bankAccountHolder: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="Bank Account # (Encrypted)" value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="IFSC Code (Optional)" value={form.bankIfsc} onChange={(e) => setForm({ ...form, bankIfsc: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="Notes (Optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Saving Vendor...' : editingId ? 'Update Vendor' : 'Save Vendor'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); setEditingId(null); }} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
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
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading vendors...</td></tr>
              ) : !(data?.items ?? []).length ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No vendors available.</td></tr>
              ) : (
                (data?.items ?? []).map((v) => (
                  <tr key={v.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{v.code}</td>
                    <td className="p-3">{v.name}</td>
                    <td className="p-3">{v.contactPerson || '—'}</td>
                    <td className="p-3 text-xs">{v.email}</td>
                    <td className="p-3 text-xs">{PAYMENT_TERMS_LABELS[v.paymentTerms] || v.paymentTerms}</td>
                    <td className="p-3">{formatINR(v.outstandingPayablePaise)}</td>
                    <td className="p-3"><StatusPill status={v.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => setViewVendorId(v.id)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      <button onClick={() => openEdit(v)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => toggleArchive(v)} className="text-[#64748B] hover:underline">
                        {v.status === 'ACTIVE' ? 'Archive' : 'Restore'}
                      </button>
                      <button onClick={() => deleteVendor(v)} className="text-[#991B1B] hover:underline">
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {viewVendorId && vendorDetail && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-xl w-full space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <h3 className="text-base font-bold text-[#24465F]">{vendorDetail.code} — {vendorDetail.name}</h3>
                <StatusPill status={vendorDetail.status} />
              </div>
              <p><strong>Contact:</strong> {vendorDetail.contactPerson || '—'} • {vendorDetail.email} • {vendorDetail.phone}</p>
              <p><strong>Address:</strong> {vendorDetail.addressLine1}, {vendorDetail.city}, {vendorDetail.state} {vendorDetail.pinCode}</p>
              <p><strong>Payment Terms:</strong> {PAYMENT_TERMS_LABELS[vendorDetail.paymentTerms] || vendorDetail.paymentTerms} • <strong>Bank:</strong> {vendorDetail.bankName || '—'} {vendorDetail.bankAccountMasked || ''}</p>
              <p><strong>Purchase Orders:</strong> {vendorDetail.purchaseOrders?.length ?? 0} • <strong>Invoices:</strong> {vendorDetail.vendorInvoices?.length ?? 0}</p>
              <div className="flex justify-end pt-2">
                <button onClick={() => setViewVendorId(null)} className="ex-btn-primary px-4 py-2">Close</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
