'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  History,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { getCurrentPaymentLink, PaymentLinkSummary } from '@/lib/sales-invoice-payments';

interface SalesInvItem {
  id: string;
  invoiceNumber: string;
  grandTotalPaise: number;
  paidPaise: number;
  outstandingPaise: number;
  status: string;
  customer: { name: string; email: string };
  salesOrder: { orderNumber: string };
  paymentLinks: Array<PaymentLinkSummary & {
    token: string;
    customerEmail: string;
    paidAt: string | null;
    latestEmailStatus: string | null;
    latestEmailAt: string | null;
  }>;
}

interface CustomerPayment {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber: string;
  amountPaise: number;
  status: string;
  allocations: Array<{ salesInvoiceId: string; allocatedPaise: number }>;
}

type InvoiceDialog =
  | { kind: 'invoice' | 'payment-link' | 'payment-history'; invoiceId: string }
  | null;

export default function SalesInvoicesPage() {
  const qc = useQueryClient();
  const { data, isLoading, refetch } = useQuery({
    queryKey: QUERY_KEYS.salesInvoices,
    queryFn: () => apiFetch<PaginatedResult<SalesInvItem>>('/finance/sales-invoices'),
    refetchInterval: 15_000,
  });
  const { data: orders } = useQuery({
    queryKey: QUERY_KEYS.salesOrders,
    queryFn: () =>
      apiFetch<PaginatedResult<{ id: string; orderNumber: string; status: string; customer: { name: string } }>>(
        '/sales/orders?pageSize=50'
      ),
  });

  const [showAdd, setShowAdd] = useState(false);
  const [salesOrderId, setSalesOrderId] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dialog, setDialog] = useState<InvoiceDialog>(null);
  const activeInvoice = dialog
    ? data?.items.find((invoice) => invoice.id === dialog.invoiceId)
    : undefined;
  const currentPaymentLink = activeInvoice
    ? getCurrentPaymentLink(activeInvoice.paymentLinks, activeInvoice.outstandingPaise)
    : undefined;

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/finance/sales-invoices', {
        method: 'POST',
        body: JSON.stringify({ salesOrderId, postImmediately: true }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Sales Invoice generated and posted.');
      setShowAdd(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to generate invoice.');
    }
  }

  async function refreshPaymentStatus() {
    setBusyAction('refresh');
    try {
      const result = await refetch();
      if (result.error) throw result.error;
      await Promise.all([
        qc.invalidateQueries({ queryKey: QUERY_KEYS.payments }),
        qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard }),
      ]);
      toast.success('Invoice and payment status refreshed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to refresh payment status.');
    } finally {
      setBusyAction(null);
    }
  }

  async function createPayLink(inv: SalesInvItem) {
    setBusyAction(`create:${inv.id}`);
    try {
      const result = await apiFetch<{ reused: boolean }>('/finance/payment-links', {
        method: 'POST',
        body: JSON.stringify({
          salesInvoiceId: inv.id,
          amountPaise: inv.outstandingPaise,
          expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices });
      toast.success(result.reused ? 'Existing active payment link reused.' : 'Payment link created.');
      setDialog({ kind: 'payment-link', invoiceId: inv.id });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create payment link.');
    } finally {
      setBusyAction(null);
    }
  }

  async function downloadInvoicePdf(inv: SalesInvItem) {
    setBusyAction(`pdf:${inv.id}`);
    try {
      const response = await fetch(`/api/v1/finance/sales-invoices/${inv.id}/pdf`, {
        credentials: 'include',
      });
      if (!response.ok) throw new Error(`PDF request failed with status ${response.status}.`);
      const pdfUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = pdfUrl;
      anchor.download = `${inv.invoiceNumber}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 30_000);
      toast.success('Invoice PDF is ready.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to prepare PDF.');
    } finally {
      setBusyAction(null);
    }
  }

  async function copyPaymentLink(token: string) {
    try {
      await navigator.clipboard.writeText(getPublicPaymentUrl(token));
      toast.success('Payment link copied.');
    } catch {
      toast.error('Could not copy the payment link. Open it and copy the URL manually.');
    }
  }

  async function emailPaymentLink(
    link: NonNullable<typeof currentPaymentLink> & {
      customerEmail: string;
      latestEmailStatus: string | null;
      latestEmailAt: string | null;
    },
    action: 'send' | 'resend'
  ) {
    const actionKey = `${action}:${link.id}`;
    setBusyAction(actionKey);
    try {
      const result = await apiFetch<{ status: string; recipient: string; error?: string }>(
        `/finance/payment-links/${link.id}/${action}`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': `${link.id}:${action}:${crypto.randomUUID()}` },
        }
      );
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices });
      if (result.status === 'ACCEPTED' || result.status === 'DELIVERED') {
        toast.success(`Payment link ${action === 'send' ? 'sent' : 'resent'} to ${result.recipient}.`);
      } else {
        toast.error(`Email status: ${result.status}${result.error ? ` — ${result.error}` : ''}`);
      }
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to send the payment link.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <AppShell title="Sales Invoices">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#64748B]">Generate customer invoices from dispatched sales orders.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void refreshPaymentStatus()}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E4E0D6] px-3 py-2 text-sm font-medium text-[#24465F] hover:bg-[#F7F4EB] disabled:opacity-60"
            >
              {busyAction === 'refresh' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {busyAction === 'refresh' ? 'Refreshing Payment Status...' : 'Refresh Payment Status'}
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(!showAdd)}
              className="ex-btn-primary px-4 py-2 text-sm font-medium"
            >
              Generate Sales Invoice
            </button>
          </div>
        </div>

        {showAdd && (
          <form onSubmit={generate} className="ex-card flex flex-wrap items-center gap-3 p-5">
            <select
              value={salesOrderId}
              onChange={(e) => setSalesOrderId(e.target.value)}
              className="min-w-[280px] rounded-lg border border-[#E4E0D6] px-3 py-2 text-sm"
              required
            >
              <option value="">Select Dispatched Sales Order</option>
              {(orders?.items ?? [])
                .filter((order) =>
                  ['DISPATCHED', 'DELIVERED', 'PARTIALLY_DISPATCHED'].includes(order.status)
                )
                .map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.orderNumber} — {order.customer.name}
                  </option>
                ))}
            </select>
            <button type="submit" className="ex-btn-emerald px-4 py-2 text-sm font-medium">
              Post Invoice
            </button>
          </form>
        )}

        <div className="ex-card overflow-x-auto">
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col className="w-[12%]" />
              <col className="w-[11%]" />
              <col className="w-[15%]" />
              <col className="w-[11%]" />
              <col className="w-[10%]" />
              <col className="w-[13%]" />
              <col className="w-[9%]" />
              <col className="w-[19%]" />
            </colgroup>
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="px-3 py-3">Invoice Number</th>
                <th className="px-3 py-3">Sales Order</th>
                <th className="px-3 py-3">Customer</th>
                <th className="px-3 py-3 text-right">Total Amount</th>
                <th className="px-3 py-3 text-right">Paid Amount</th>
                <th className="px-3 py-3 text-right">Outstanding Amount</th>
                <th className="px-3 py-3 text-center">Status</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-[#64748B]">
                    Loading sales invoices...
                  </td>
                </tr>
              ) : (data?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-[#64748B]">
                    No sales invoices available.
                  </td>
                </tr>
              ) : (
                (data?.items ?? []).map((invoice) => {
                  const activeLink = getCurrentPaymentLink(
                    invoice.paymentLinks,
                    invoice.outstandingPaise
                  );
                  const isPaid = invoice.outstandingPaise <= 0;
                  return (
                    <tr key={invoice.id} className="h-16 align-middle hover:bg-[#FBFAF6]">
                      <td className="truncate px-3 py-3 font-semibold text-[#24465F]" title={invoice.invoiceNumber}>
                        {invoice.invoiceNumber}
                      </td>
                      <td className="truncate px-3 py-3" title={invoice.salesOrder.orderNumber}>
                        {invoice.salesOrder.orderNumber}
                      </td>
                      <td className="truncate px-3 py-3" title={invoice.customer.name}>
                        {invoice.customer.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        {formatINR(invoice.grandTotalPaise)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        {formatINR(invoice.paidPaise)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">
                        {formatINR(invoice.outstandingPaise)}
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusPill status={invoice.status} />
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-1 whitespace-nowrap">
                          <ActionButton
                            label="View Invoice"
                            onClick={() => setDialog({ kind: 'invoice', invoiceId: invoice.id })}
                          >
                            <Eye className="h-4 w-4" />
                            <span>View</span>
                          </ActionButton>
                          <ActionButton
                            label={busyAction === `pdf:${invoice.id}` ? 'Preparing PDF...' : 'Download PDF'}
                            disabled={busyAction !== null}
                            onClick={() => void downloadInvoicePdf(invoice)}
                          >
                            {busyAction === `pdf:${invoice.id}` ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4" />
                            )}
                            <span>{busyAction === `pdf:${invoice.id}` ? 'Preparing PDF...' : 'PDF'}</span>
                          </ActionButton>
                          {isPaid ? (
                            <ActionButton
                              label="Payment History"
                              onClick={() =>
                                setDialog({ kind: 'payment-history', invoiceId: invoice.id })
                              }
                            >
                              <History className="h-4 w-4" />
                              <span>History</span>
                            </ActionButton>
                          ) : activeLink ? (
                            <ActionButton
                              label="Manage Payment Link"
                              onClick={() =>
                                setDialog({ kind: 'payment-link', invoiceId: invoice.id })
                              }
                            >
                              <Link2 className="h-4 w-4" />
                              <span>Manage Link</span>
                            </ActionButton>
                          ) : (
                            <ActionButton
                              label={
                                busyAction === `create:${invoice.id}`
                                  ? 'Creating Payment Link...'
                                  : 'Create Payment Link'
                              }
                              disabled={busyAction !== null}
                              onClick={() => void createPayLink(invoice)}
                              tone="green"
                            >
                              {busyAction === `create:${invoice.id}` ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Link2 className="h-4 w-4" />
                              )}
                              <span>
                                {busyAction === `create:${invoice.id}`
                                  ? 'Creating Payment Link...'
                                  : 'Create Link'}
                              </span>
                            </ActionButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {dialog?.kind === 'invoice' && activeInvoice && (
        <InvoiceDetailsDialog invoice={activeInvoice} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'payment-link' && activeInvoice && (
        <PaymentLinkDialog
          invoice={activeInvoice}
          currentLink={currentPaymentLink}
          busyAction={busyAction}
          onCopy={copyPaymentLink}
          onEmail={emailPaymentLink}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'payment-history' && activeInvoice && (
        <PaymentHistoryDialog invoice={activeInvoice} onClose={() => setDialog(null)} />
      )}
    </AppShell>
  );
}

function ActionButton({
  label,
  onClick,
  disabled = false,
  tone = 'navy',
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'navy' | 'green';
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        tone === 'green'
          ? 'text-[#287D64] hover:bg-[#E4F1E9]'
          : 'text-[#24465F] hover:bg-[#EFEADF]'
      }`}
    >
      {children}
    </button>
  );
}

function DialogFrame({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17212B]/45 p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="invoice-dialog-title"
        className="ex-card max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="invoice-dialog-title" className="text-lg font-semibold text-[#24465F]">
              {title}
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-md p-1 text-[#64748B] hover:bg-[#EFEADF]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function InvoiceDetailsDialog({
  invoice,
  onClose,
}: {
  invoice: SalesInvItem;
  onClose: () => void;
}) {
  return (
    <DialogFrame
      title={`Invoice ${invoice.invoiceNumber}`}
      subtitle={`${invoice.salesOrder.orderNumber} · ${invoice.customer.name}`}
      onClose={onClose}
    >
      <div className="grid gap-3 rounded-xl border border-[#E4E0D6] bg-[#F7F4EB] p-4 sm:grid-cols-2">
        <InvoiceValue label="Customer" value={invoice.customer.name} />
        <InvoiceValue label="Invoice Status" value={invoice.status} />
        <InvoiceValue label="Total Amount" value={formatINR(invoice.grandTotalPaise)} />
        <InvoiceValue label="Paid Amount" value={formatINR(invoice.paidPaise)} />
        <InvoiceValue label="Outstanding Amount" value={formatINR(invoice.outstandingPaise)} />
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="ex-btn-primary px-4 py-2 text-sm">
          Close
        </button>
      </div>
    </DialogFrame>
  );
}

function PaymentLinkDialog({
  invoice,
  currentLink,
  busyAction,
  onCopy,
  onEmail,
  onClose,
}: {
  invoice: SalesInvItem;
  currentLink: SalesInvItem['paymentLinks'][number] | undefined;
  busyAction: string | null;
  onCopy: (token: string) => Promise<void>;
  onEmail: (
    link: SalesInvItem['paymentLinks'][number],
    action: 'send' | 'resend'
  ) => Promise<void>;
  onClose: () => void;
}) {
  const historicalLinks = invoice.paymentLinks.filter((link) => link.id !== currentLink?.id);
  const hasSuccessfulEmail =
    currentLink?.latestEmailStatus === 'ACCEPTED' ||
    currentLink?.latestEmailStatus === 'DELIVERED';
  const emailOutcomeUncertain = currentLink?.latestEmailStatus === 'SENDING';

  return (
    <DialogFrame
      title="Manage Payment Link"
      subtitle={`Invoice ${invoice.invoiceNumber} · ${invoice.customer.name}`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid gap-3 rounded-xl border border-[#E4E0D6] bg-[#F7F4EB] p-4 sm:grid-cols-2">
          <InvoiceValue label="Invoice Number" value={invoice.invoiceNumber} />
          <InvoiceValue label="Customer" value={invoice.customer.name} />
          <InvoiceValue label="Outstanding Amount" value={formatINR(invoice.outstandingPaise)} />
          <InvoiceValue label="Link Status" value={currentLink?.status ?? 'No valid active link'} />
          <InvoiceValue
            label="Expiry Date"
            value={currentLink ? formatDate(currentLink.expiresAt) : '—'}
          />
          <InvoiceValue
            label="Recipient Email"
            value={currentLink?.customerEmail || invoice.customer.email || 'No email on file'}
          />
          <InvoiceValue
            label="Email Delivery Status"
            value={currentLink?.latestEmailStatus ?? 'Not sent'}
          />
          <InvoiceValue
            label="Last Email Action"
            value={currentLink?.latestEmailAt ? formatDate(currentLink.latestEmailAt) : 'None'}
          />
        </div>

        {currentLink ? (
          <div className="flex flex-wrap gap-2">
            <a
              href={getPublicPaymentUrl(currentLink.token)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E0D6] px-3 py-2 text-sm font-medium text-[#24465F] hover:bg-[#F7F4EB]"
            >
              <ExternalLink className="h-4 w-4" /> Open Payment Link
            </a>
            <button
              type="button"
              onClick={() => void onCopy(currentLink.token)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E0D6] px-3 py-2 text-sm font-medium text-[#24465F] hover:bg-[#F7F4EB]"
            >
              <Copy className="h-4 w-4" /> Copy Payment Link
            </button>
            <button
              type="button"
              onClick={() => void onEmail(currentLink, 'send')}
              disabled={busyAction !== null || hasSuccessfulEmail || emailOutcomeUncertain}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#287D64] px-3 py-2 text-sm font-medium text-white hover:bg-[#216752] disabled:opacity-50"
            >
              {busyAction === `send:${currentLink.id}` ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              {busyAction === `send:${currentLink.id}` ? 'Sending Payment Link...' : 'Send Payment Link'}
            </button>
            <button
              type="button"
              onClick={() => void onEmail(currentLink, 'resend')}
              disabled={
                busyAction !== null ||
                !currentLink.latestEmailStatus ||
                emailOutcomeUncertain
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#287D64] px-3 py-2 text-sm font-medium text-[#287D64] hover:bg-[#E4F1E9] disabled:opacity-50"
            >
              {busyAction === `resend:${currentLink.id}` ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              {busyAction === `resend:${currentLink.id}`
                ? 'Resending Payment Link...'
                : 'Resend Payment Link'}
            </button>
          </div>
        ) : (
          <p className="rounded-lg border border-[#E4E0D6] p-3 text-sm text-[#64748B]">
            No current payable link. Close this window and create a new link for the outstanding amount.
          </p>
        )}

        <details className="rounded-lg border border-[#E4E0D6] px-4 py-3">
          <summary className="cursor-pointer select-none text-sm font-semibold text-[#24465F]">
            Payment Link History ({historicalLinks.length})
          </summary>
          {historicalLinks.length === 0 ? (
            <p className="pt-3 text-sm text-[#64748B]">No older payment links.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[#E4E0D6]">
              {historicalLinks.map((link) => (
                <li key={link.id} className="grid gap-1 py-3 text-sm sm:grid-cols-3">
                  <span className="font-medium">{formatINR(link.amountPaise)}</span>
                  <span className="text-[#64748B]">Status: {link.status}</span>
                  <span className="text-[#64748B]">Expired: {formatDate(link.expiresAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      </div>
    </DialogFrame>
  );
}

function PaymentHistoryDialog({
  invoice,
  onClose,
}: {
  invoice: SalesInvItem;
  onClose: () => void;
}) {
  const { data: payments = [], isLoading, isError } = useQuery({
    queryKey: [...QUERY_KEYS.payments, 'INBOUND_CUSTOMER', invoice.id],
    queryFn: () =>
      apiFetch<CustomerPayment[]>('/finance/payments?direction=INBOUND_CUSTOMER'),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const invoicePayments = payments.flatMap((payment) =>
    payment.allocations
      .filter((allocation) => allocation.salesInvoiceId === invoice.id)
      .map((allocation) => ({ payment, allocation }))
  );

  return (
    <DialogFrame
      title={`Payment History · ${invoice.invoiceNumber}`}
      subtitle={`${invoice.customer.name} · Outstanding ${formatINR(invoice.outstandingPaise)}`}
      onClose={onClose}
    >
      {isLoading ? (
        <p className="text-sm text-[#64748B]">Loading payment history...</p>
      ) : isError ? (
        <p role="alert" className="text-sm text-[#991B1B]">
          Unable to load payment history. Please retry.
        </p>
      ) : invoicePayments.length === 0 ? (
        <p className="rounded-lg bg-[#F7F4EB] p-4 text-sm text-[#64748B]">
          No recorded customer payments are allocated to this invoice.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E4E0D6]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#EFEADF] text-xs uppercase text-[#64748B]">
              <tr>
                <th className="px-3 py-2">Payment</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Method / Reference</th>
                <th className="px-3 py-2 text-right">Applied</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {invoicePayments.map(({ payment, allocation }) => (
                <tr key={`${payment.id}:${invoice.id}`}>
                  <td className="px-3 py-2 font-medium">{payment.paymentNumber}</td>
                  <td className="whitespace-nowrap px-3 py-2">{formatDate(payment.paymentDate)}</td>
                  <td className="px-3 py-2">
                    {payment.paymentMethod} · {payment.referenceNumber}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {formatINR(allocation.allocatedPaise)}
                  </td>
                  <td className="px-3 py-2">{payment.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="rounded-lg border border-[#E4E0D6] px-4 py-3">
        <summary className="cursor-pointer select-none text-sm font-semibold text-[#24465F]">
          Payment Link History ({invoice.paymentLinks.length})
        </summary>
        {invoice.paymentLinks.length === 0 ? (
          <p className="pt-3 text-sm text-[#64748B]">No payment links found.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#E4E0D6]">
            {invoice.paymentLinks.map((link) => (
              <li key={link.id} className="grid gap-1 py-3 text-sm sm:grid-cols-3">
                <span className="font-medium">{formatINR(link.amountPaise)}</span>
                <span className="text-[#64748B]">Status: {link.status}</span>
                <span className="text-[#64748B]">Expires: {formatDate(link.expiresAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </DialogFrame>
  );
}

function InvoiceValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-[#64748B]">{label}</div>
      <div className="mt-1 break-words text-sm font-semibold text-[#24465F]">{value}</div>
    </div>
  );
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

function getPublicPaymentUrl(token: string): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || window.location.origin;
  return new URL(`/pay/${token}`, appUrl).toString();
}
