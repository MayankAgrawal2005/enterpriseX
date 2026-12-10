'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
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
  const { data: payments = [], isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.payments, 'INBOUND_CUSTOMER'],
    queryFn: () => apiFetch<PaymentItem[]>('/finance/payments?direction=INBOUND_CUSTOMER'),
  });
  const { data: invoices } = useQuery({
    queryKey: QUERY_KEYS.salesInvoices,
    queryFn: () =>
      apiFetch<
        PaginatedResult<{
          id: string;
          invoiceNumber: string;
          customerId: string;
          grandTotalPaise: number;
          paidAmountPaise: number;
          outstandingPaise: number;
          status: string;
          customer: { name: string };
        }>
      >('/finance/sales-invoices?pageSize=50'),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/finance/accounts'),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('BANK_TRANSFER');
  const [amountRupees, setAmountRupees] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedInv = invoices?.items.find((i) => i.id === invoiceId);
  const bankCashAccounts = accounts.filter((a) => a.code === '1010' || a.code === '1000');

  async function record(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedInv) return;
    setSubmitting(true);
    try {
      const amountPaise = rupeesToPaise(amountRupees);
      await apiFetch('/finance/payments/customer', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedInv.customerId,
          accountId,
          paymentDate,
          paymentMethod,
          amountPaise,
          referenceNumber,
          notes: notes || undefined,
          allocations: [{ salesInvoiceId: selectedInv.id, allocatedPaise: amountPaise }],
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.payments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Customer payment recorded and posted.');
      setShowAdd(false);
      setInvoiceId('');
      setAmountRupees('');
      setReferenceNumber('');
      setNotes('');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to record payment.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell title="Customer Payments">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Record customer receipts and manage invoice allocations.</p>
          <button onClick={() => setShowAdd(!showAdd)} className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Record Payment
          </button>
        </div>

        {showAdd && (
          <form onSubmit={record} className="ex-card p-5 space-y-4 text-xs">
            <div className="grid sm:grid-cols-3 gap-3">
              <select value={invoiceId} onChange={(e) => {
                const inv = invoices?.items.find((x) => x.id === e.target.value);
                setInvoiceId(e.target.value);
                if (inv) setAmountRupees(String(inv.outstandingPaise / 100));
              }} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required>
                <option value="">Select Open Sales Invoice *</option>
                {(invoices?.items ?? []).filter((i) => i.outstandingPaise > 0).map((i) => (
                  <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.customer.name} ({formatINR(i.outstandingPaise)})</option>
                ))}
              </select>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required>
                <option value="">Select Receiving Account *</option>
                {bankCashAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]">
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
              </select>
              <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input type="number" step="0.01" placeholder="Amount Received (INR) *" value={amountRupees} onChange={(e) => setAmountRupees(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="Reference (e.g. SS-CUSTOMER-PAY-001) *" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6]" required />
              <input placeholder="Notes (Optional)" value={notes} onChange={(e) => setNotes(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] sm:col-span-3" />
            </div>

            {selectedInv && (
              <div className="p-3 rounded-lg bg-[#F7F4EB] border border-[#E4E0D6] flex flex-wrap gap-6">
                <span>Customer: <strong>{selectedInv.customer.name}</strong></span>
                <span>Invoice Amount: <strong>{formatINR(selectedInv.grandTotalPaise)}</strong></span>
                <span>Outstanding: <strong className="text-[#287D64]">{formatINR(selectedInv.outstandingPaise)}</strong></span>
              </div>
            )}

            <div className="flex gap-2">
              <button type="submit" disabled={submitting} className="ex-btn-emerald px-4 py-2 font-semibold inline-flex items-center gap-1.5">
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {submitting ? 'Processing Payment...' : 'Post Payment'}
              </button>
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-lg border border-[#E4E0D6]">Cancel</button>
            </div>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr><th className="p-3">Payment #</th><th className="p-3">Customer</th><th className="p-3">Reference</th><th className="p-3">Method</th><th className="p-3">Amount</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">Loading customer payments...</td></tr>
              ) : payments.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-[#64748B]">No customer payments available.</td></tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 font-medium">{p.paymentNumber}</td>
                    <td className="p-3">{p.customer?.name || '-'}</td>
                    <td className="p-3">{p.referenceNumber}</td>
                    <td className="p-3 text-xs">{p.paymentMethod}</td>
                    <td className="p-3 font-medium">{formatINR(p.amountPaise)}</td>
                    <td className="p-3"><StatusPill status={p.status} /></td>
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
