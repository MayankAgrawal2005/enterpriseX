'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult, rupeesToPaise } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface PaymentItem {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber: string;
  amountPaise: number;
  status: string;
  vendor?: { name: string };
}

export default function VendorPaymentsPage() {
  const qc = useQueryClient();
  const { data: payments = [] } = useQuery({
    queryKey: [...QUERY_KEYS.payments, 'OUTBOUND_VENDOR'],
    queryFn: () => apiFetch<PaymentItem[]>('/finance/payments?direction=OUTBOUND_VENDOR'),
  });
  const { data: invoices } = useQuery({
    queryKey: QUERY_KEYS.vendorInvoices,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; invoiceNumber: string; vendorId: string; outstandingPaise: number; status: string; vendor: { name: string } }>>('/finance/vendor-invoices?pageSize=50'),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/finance/accounts'),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [accountId, setAccountId] = useState('');

  const selectedInv = invoices?.items.find((i) => i.id === invoiceId);
  const bankCashAccounts = accounts.filter((a) => a.code === '1010' || a.code === '1000');

  async function record(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedInv) return;
    try {
      const amountPaise = rupeesToPaise(amountRupees);
      await apiFetch('/finance/payments/vendor', {
        method: 'POST',
        body: JSON.stringify({
          vendorId: selectedInv.vendorId,
          accountId,
          amountPaise,
          referenceNumber,
          submitForApproval: true,
          allocations: [{ vendorInvoiceId: selectedInv.id, allocatedPaise: amountPaise }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.payments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      toast.success('Vendor payment submitted for approval.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to record payment.');
    }
  }

  async function postPayment(id: string) {
    try {
      await apiFetch(`/finance/payments/${id}/post`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.payments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.vendorInvoices });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Vendor payment posted to ledger.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to post payment.');
    }
  }

  return (
    <AppShell title="Vendor Payments">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Record simulated/external vendor transfers (approval required before posting).</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Record Vendor Payment</button>
        </div>

        {showAdd && (
          <form onSubmit={record} className="ex-card p-5 grid sm:grid-cols-4 gap-3">
            <select value={invoiceId} onChange={(e) => {
              const inv = invoices?.items.find((x) => x.id === e.target.value);
              setInvoiceId(e.target.value);
              if (inv) setAmountRupees(String(inv.outstandingPaise / 100));
            }} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Posted Vendor Invoice</option>
              {(invoices?.items ?? []).filter((i) => i.outstandingPaise > 0 && ['POSTED', 'PARTIALLY_PAID'].includes(i.status)).map((i) => (
                <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.vendor.name} ({formatINR(i.outstandingPaise)})</option>
              ))}
            </select>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Payment Account</option>
              {bankCashAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
            <input type="number" step="0.01" placeholder="Amount (INR)" value={amountRupees} onChange={(e) => setAmountRupees(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Reference (e.g. VENDOR-PAY-001)" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium w-fit">Submit for Approval</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Payment #</th><th className="p-3">Vendor</th><th className="p-3">Method</th><th className="p-3">Reference</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-medium">{p.paymentNumber}</td>
                  <td className="p-3">{p.vendor?.name}</td>
                  <td className="p-3">{p.paymentMethod}</td>
                  <td className="p-3">{p.referenceNumber}</td>
                  <td className="p-3 font-medium">{formatINR(p.amountPaise)}</td>
                  <td className="p-3"><StatusPill status={p.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {p.status === 'APPROVED' && <button onClick={() => postPayment(p.id)} className="text-[#287D64] font-semibold hover:underline">Post Payment</button>}
                    <a href={`/api/v1/finance/payments/${p.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">Voucher PDF</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
