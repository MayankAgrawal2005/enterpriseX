'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError } from '@/lib/api';

interface BillingData {
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    billingPeriod: string;
    amountPaise: number;
    paymentStatus: string;
    dueDate: string;
    organization: { id: string; code: string; name: string };
  }>;
  payments: Array<{
    id: string;
    purpose: string;
    amountPaise: number;
    paymentMethod: string;
    status: string;
    paidAt: string;
    billingInvoice: { invoiceNumber: string; organization: { name: string } };
  }>;
}

export default function PlatformBillingPage() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [orgId, setOrgId] = useState('');
  const [amountInr, setAmountInr] = useState('999');
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

  const { data, isLoading } = useQuery({
    queryKey: ['platform-billing'],
    queryFn: () => apiFetch<BillingData>('/platform/billing'),
  });

  const { data: companies } = useQuery({
    queryKey: ['platform-companies-mini'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; code: string; name: string }> }>('/platform/companies?limit=50'),
  });

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/platform/billing/invoices', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId || companies?.items?.[0]?.id,
          amountPaise: Math.round(Number(amountInr) * 100),
          dueDate,
        }),
      });
      toast.success('Platform billing invoice generated.');
      setShowCreate(false);
      qc.invalidateQueries({ queryKey: ['platform-billing'] });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create invoice.');
    }
  }

  return (
    <AppShell title="Platform Billing">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#202C36]">Platform Billing</h2>
            <p className="text-xs text-[#64748B]">SaaS subscription invoices and Razorpay Test Mode platform payments (isolated from tenant sales).</p>
          </div>
          <button onClick={() => setShowCreate(true)} className="ex-btn-primary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Generate Invoice
          </button>
        </div>

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#EFEADF] font-semibold">
              <tr>
                <th className="p-3">Invoice #</th>
                <th className="p-3">Company</th>
                <th className="p-3">Period</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Due Date</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading...</td></tr>
              ) : !data?.invoices.length ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No platform invoices yet</td></tr>
              ) : (
                data.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="p-3 font-semibold text-[#24465F]">{inv.invoiceNumber}</td>
                    <td className="p-3">{inv.organization.name} ({inv.organization.code})</td>
                    <td className="p-3">{inv.billingPeriod}</td>
                    <td className="p-3 font-semibold">₹{(inv.amountPaise / 100).toLocaleString('en-IN')}</td>
                    <td className="p-3">{new Date(inv.dueDate).toLocaleDateString()}</td>
                    <td className="p-3 font-semibold">{inv.paymentStatus}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {showCreate && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <form onSubmit={handleCreateInvoice} className="ex-card p-6 max-w-md w-full space-y-3 text-xs">
              <h3 className="text-base font-bold text-[#24465F]">Generate Platform Billing Invoice</h3>
              <select value={orgId || companies?.items?.[0]?.id || ''} onChange={(e) => setOrgId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]">
                {companies?.items?.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </select>
              <input type="number" min="1" placeholder="Amount (INR)" value={amountInr} onChange={(e) => setAmountInr(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6]" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 border border-[#E4E0D6] rounded-lg">Cancel</button>
                <button type="submit" className="ex-btn-primary px-4 py-2 font-semibold">Generate</button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
