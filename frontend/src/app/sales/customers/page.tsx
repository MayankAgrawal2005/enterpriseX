'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Edit2, Eye, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface CustomerItem {
  id: string;
  code: string;
  name: string;
  customerType: string;
  contactPerson?: string | null;
  email: string;
  phone: string;
  paymentTerms?: string;
  outstandingReceivablePaise: number;
  status: string;
}

interface CustomerDetail extends CustomerItem {
  billingAddress1: string;
  billingCity: string;
  billingState: string;
  billingPinCode: string;
  gstin?: string | null;
  pan?: string | null;
  creditLimitPaise?: number | null;
  notes?: string | null;
  salesOrders?: Array<{ id: string; orderNumber: string; grandTotalPaise: number; status: string }>;
  salesInvoices?: Array<{ id: string; invoiceNumber: string; grandTotalPaise: number; outstandingPaise: number; status: string }>;
}

const PAYMENT_TERMS_LABELS: Record<string, string> = {
  IMMEDIATE: 'Immediate',
  NET_15: 'Net 15 Days',
  NET_30: 'Net 30 Days',
  NET_45: 'Net 45 Days',
  NET_60: 'Net 60 Days',
};

export default function CustomersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewCustomerId, setViewCustomerId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    customerType: 'BUSINESS',
    contactPerson: '',
    email: '',
    phone: '',
    billingAddress1: '',
    billingCity: '',
    billingState: '',
    billingPinCode: '',
    sameAsBilling: true,
    gstin: '',
    pan: '',
    paymentTerms: 'NET_30',
    creditLimitInr: '',
    notes: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.customers, search],
    queryFn: () => apiFetch<PaginatedResult<CustomerItem>>(`/master/customers?search=${encodeURIComponent(search)}`),
  });

  const { data: customerDetail } = useQuery({
    queryKey: ['customer-detail', viewCustomerId],
    queryFn: () => apiFetch<CustomerDetail>(`/master/customers/${viewCustomerId}`),
    enabled: Boolean(viewCustomerId),
  });

  function resetForm() {
    setForm({
      name: '', customerType: 'BUSINESS', contactPerson: '', email: '', phone: '',
      billingAddress1: '', billingCity: '', billingState: '', billingPinCode: '',
      sameAsBilling: true, gstin: '', pan: '', paymentTerms: 'NET_30', creditLimitInr: '', notes: '',
    });
  }

  async function openEdit(c: CustomerItem) {
    try {
      const full = await apiFetch<CustomerDetail>(`/master/customers/${c.id}`);
      setEditingId(c.id);
      setShowAdd(true);
      setForm({
        name: full.name,
        customerType: full.customerType || 'BUSINESS',
        contactPerson: full.contactPerson || '',
        email: full.email,
        phone: full.phone,
        billingAddress1: full.billingAddress1 || '',
        billingCity: full.billingCity || '',
        billingState: full.billingState || '',
        billingPinCode: full.billingPinCode || '',
        sameAsBilling: true,
        gstin: full.gstin || '',
        pan: full.pan || '',
        paymentTerms: full.paymentTerms || 'NET_30',
        creditLimitInr: full.creditLimitPaise ? String(full.creditLimitPaise / 100) : '',
        notes: full.notes || '',
      });
    } catch {
      toast.error('Failed to load customer details.');
    }
  }

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        customerType: form.customerType,
        contactPerson: form.contactPerson || undefined,
        email: form.email,
        phone: form.phone,
        billingAddress1: form.billingAddress1,
        billingCity: form.billingCity,
        billingState: form.billingState,
        billingPinCode: form.billingPinCode,
        sameAsBilling: form.sameAsBilling,
        gstin: form.gstin || null,
        pan: form.pan || null,
        paymentTerms: form.paymentTerms,
        creditLimitPaise: form.creditLimitInr.trim() ? rupeesToPaise(form.creditLimitInr) : null,
        notes: form.notes || null,
      };
      if (editingId) {
        await apiFetch(`/master/customers/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) });
        toast.success('Customer updated.');
      } else {
        await apiFetch('/master/customers', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Customer created.');
      }
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.customers });
      await qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
      setShowAdd(false);
      setEditingId(null);
      resetForm();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save customer.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchive(c: CustomerItem) {
    await apiFetch(`/master/customers/${c.id}/${c.status === 'ACTIVE' ? 'archive' : 'restore'}`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: QUERY_KEYS.customers });
    toast.success(c.status === 'ACTIVE' ? 'Customer archived.' : 'Customer restored.');
  }

  async function deleteCustomer(c: CustomerItem) {
    if (!confirm(`Delete unused customer ${c.code} — ${c.name}?`)) return;
    try {
      await apiFetch(`/master/customers/${c.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.customers });
      toast.success('Customer deleted.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Cannot delete customer.');
    }
  }

  return (
    <AppShell title="Customers">
      <div className="space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers..." className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72" />
          <button onClick={() => { setEditingId(null); resetForm(); setShowAdd(!showAdd); }} className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Add Customer
          </button>
        </div>

        {showAdd && (
          <form onSubmit={saveCustomer} className="ex-card p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-[#24465F]">{editingId ? 'Edit Customer' : 'Add New Customer'}</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <input placeholder="Customer Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <select value={form.customerType} onChange={(e) => setForm({ ...form, customerType: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
                <option value="BUSINESS">Business</option>
                <option value="INDIVIDUAL">Individual</option>
              </select>
              <input placeholder="Contact Person (Business)" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input type="email" placeholder="Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="Phone *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <select value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
                {Object.entries(PAYMENT_TERMS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
              <input placeholder="Billing Address *" value={form.billingAddress1} onChange={(e) => setForm({ ...form, billingAddress1: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="City *" value={form.billingCity} onChange={(e) => setForm({ ...form, billingCity: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="State *" value={form.billingState} onChange={(e) => setForm({ ...form, billingState: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="PIN Code *" value={form.billingPinCode} onChange={(e) => setForm({ ...form, billingPinCode: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input type="number" min="0" placeholder="Credit Limit (INR, Optional)" value={form.creditLimitInr} onChange={(e) => setForm({ ...form, creditLimitInr: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="GSTIN (Optional)" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="PAN (Optional)" value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input placeholder="Notes (Optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="px-3 py-2 rounded-lg border border-[#E4E0D6] sm:col-span-2" />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.sameAsBilling} onChange={(e) => setForm({ ...form, sameAsBilling: e.target.checked })} />
              <span>Shipping address same as Billing address</span>
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saving ? 'Saving Customer...' : editingId ? 'Update Customer' : 'Save Customer'}
              </button>
              <button type="button" onClick={() => { setShowAdd(false); setEditingId(null); }} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">Code</th>
                <th className="p-3">Customer Name</th>
                <th className="p-3">Type</th>
                <th className="p-3">Email</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Receivable</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">Loading customers...</td></tr>
              ) : !(data?.items ?? []).length ? (
                <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No customers available.</td></tr>
              ) : (
                (data?.items ?? []).map((c) => (
                  <tr key={c.id} className="hover:bg-[#F7F4EB]/60">
                    <td className="p-3 font-medium">{c.code}</td>
                    <td className="p-3">{c.name}</td>
                    <td className="p-3 text-xs">{c.customerType}</td>
                    <td className="p-3 text-xs">{c.email}</td>
                    <td className="p-3 text-xs">{c.phone}</td>
                    <td className="p-3">{formatINR(c.outstandingReceivablePaise)}</td>
                    <td className="p-3"><StatusPill status={c.status} /></td>
                    <td className="p-3 text-right space-x-2 text-xs whitespace-nowrap">
                      <button onClick={() => setViewCustomerId(c.id)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Eye className="h-3.5 w-3.5" /> View
                      </button>
                      <button onClick={() => openEdit(c)} className="inline-flex items-center gap-1 text-[#24465F] hover:underline">
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => toggleArchive(c)} className="text-[#64748B] hover:underline">
                        {c.status === 'ACTIVE' ? 'Archive' : 'Restore'}
                      </button>
                      <button onClick={() => deleteCustomer(c)} className="text-[#991B1B] hover:underline">
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {viewCustomerId && customerDetail && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="ex-card p-6 max-w-xl w-full space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <h3 className="text-base font-bold text-[#24465F]">{customerDetail.code} — {customerDetail.name}</h3>
                <StatusPill status={customerDetail.status} />
              </div>
              <p><strong>Email / Phone:</strong> {customerDetail.email} • {customerDetail.phone}</p>
              <p><strong>Billing Address:</strong> {customerDetail.billingAddress1}, {customerDetail.billingCity}, {customerDetail.billingState} {customerDetail.billingPinCode}</p>
              <p><strong>Sales Orders:</strong> {customerDetail.salesOrders?.length ?? 0} • <strong>Invoices:</strong> {customerDetail.salesInvoices?.length ?? 0}</p>
              <div className="flex justify-end pt-2">
                <button onClick={() => setViewCustomerId(null)} className="ex-btn-primary px-4 py-2">Close</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
