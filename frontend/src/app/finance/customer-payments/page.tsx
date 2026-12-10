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
  paymentMethod: string;
  referenceNumber: string;
  amountPaise: number;
  status: string;
  customer?: { name: string };
}

export default function CustomerPaymentsPage() {
  const qc = useQueryClient();
  const { data: payments = [] } = useQuery({
    queryKey: [...QUERY_KEYS.payments, 'INBOUND_CUSTOMER'],
    queryFn: () => apiFetch<PaymentItem[]>('/finance/payments?direction=INBOUND_CUSTOMER'),
  });
  const { data: invoices } = useQuery({
    queryKey: QUERY_KEYS.salesInvoices,
    queryFn: () => apiFetch<PaginatedResult<{ id: string; invoiceNumber: string; customerId: string; outstandingPaise: number; status: string; customer: { name: string } }>>('/finance/sales-invoices?pageSize=50'),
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
      await apiFetch('/finance/payments/customer', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedInv.customerId,
          accountId,
          amountPaise,
          referenceNumber,
          allocations: [{ salesInvoiceId: selectedInv.id, allocatedPaise: amountPaise }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.payments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Customer payment recorded and posted.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to record payment.');
    }
  }

  return (
    <AppShell title="Customer Payments">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Record customer receipts and manage invoice allocations.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium">Record Payment</button>
        </div>

        {showAdd && (
          <form onSubmit={record} className="ex-card p-5 grid sm:grid-cols-4 gap-3">
            <select value={invoiceId} onChange={(e) => {
              const inv = invoices?.items.find((x) => x.id === e.target.value);
              setInvoiceId(e.target.value);
              if (inv) setAmountRupees(String(inv.outstandingPaise / 100));
            }} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Open Sales Invoice</option>
              {(invoices?.items ?? []).filter((i) => i.outstandingPaise > 0).map((i) => (
                <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.customer.name} ({formatINR(i.outstandingPaise)})</option>
              ))}
            </select>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
              <option value="">Select Receiving Account</option>
              {bankCashAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
            </select>
            <input type="number" step="0.01" placeholder="Amount (INR)" value={amountRupees} onChange={(e) => setAmountRupees(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <input placeholder="Reference (e.g. CUSTOMER-PAY-001)" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium w-fit">Post Payment</button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Payment #</th><th className="p-3">Customer</th><th className="p-3">Method</th><th className="p-3">Reference</th><th className="p-3">Amount</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-medium">{p.paymentNumber}</td>
                  <td className="p-3">{p.customer?.name}</td>
                  <td className="p-3">{p.paymentMethod}</td>
                  <td className="p-3">{p.referenceNumber}</td>
                  <td className="p-3 font-medium">{formatINR(p.amountPaise)}</td>
                  <td className="p-3"><StatusPill status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
