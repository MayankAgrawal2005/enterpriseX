'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface PurchaseOrderEmailDialogProps {
  purchaseOrderId: string;
  purchaseOrderNumber: string;
  onClose: () => void;
}

interface PurchaseOrderEmailHistory {
  id: string;
  recipient: string;
  status: string;
  attempts: number;
  providerMessageId: string | null;
  createdAt: string;
  lastAttemptAt: string | null;
}

export function SendPurchaseOrderEmailDialog({
  purchaseOrderId,
  purchaseOrderNumber,
  onClose,
}: PurchaseOrderEmailDialogProps) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const { data: purchaseOrder, isLoading: loadingPurchaseOrder, isError } = useQuery({
    queryKey: ['purchase-order', purchaseOrderId],
    queryFn: () => apiFetch<{ vendor: { name: string; email: string | null } }>(`/procurement/purchase-orders/${purchaseOrderId}`),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const { data: history = [] } = useQuery({
    queryKey: ['purchase-order-email-history', purchaseOrderId],
    queryFn: () => apiFetch<PurchaseOrderEmailHistory[]>(`/procurement/purchase-orders/${purchaseOrderId}/email-history`),
  });
  const recipient = purchaseOrder?.vendor.email?.trim() ?? '';

  async function sendEmail() {
    if (!recipient) {
      toast.error('Please update the vendor email address before sending this purchase order.');
      return;
    }
    setSending(true);
    const idempotencyKey = crypto.randomUUID();
    try {
      await apiFetch(`/procurement/purchase-orders/${purchaseOrderId}/email`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          idempotencyKey,
          confirmedRecipient: recipient,
          message: message.trim() || undefined,
        }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['purchase-order-email-history', purchaseOrderId] }),
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.purchaseOrders }),
        queryClient.invalidateQueries({ queryKey: ['purchase-order', purchaseOrderId] }),
      ]);
      toast.success('Purchase Order email queued for delivery.');
      onClose();
    } catch (error) {
      if (error instanceof ApiClientError && error.statusCode === 409) {
        toast.error('The vendor email changed. Close this dialog and confirm the current address.');
      } else {
        toast.error('Unable to queue the Purchase Order email. Please try again.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="po-email-title" className="ex-card w-full max-w-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="po-email-title" className="text-lg font-semibold">Confirm Purchase Order Email</h2>
            <p className="text-sm text-[#64748B]">{purchaseOrderNumber} — this will send the issued PDF to the current vendor address.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close dialog" disabled={sending}><X className="h-5 w-5" /></button>
        </div>

        {loadingPurchaseOrder ? (
          <p className="text-sm text-[#64748B]">Loading current vendor details...</p>
        ) : isError ? (
          <p className="text-sm text-[#991B1B]">Unable to load current vendor details.</p>
        ) : (
          <>
            <div className="rounded-lg bg-[#F7F4EB] p-3 text-sm space-y-1">
              <p><span className="font-medium">Vendor:</span> {purchaseOrder?.vendor.name}</p>
              <p><span className="font-medium">Current recipient:</span> {recipient || 'No vendor email on file'}</p>
              <p><span className="font-medium">Subject:</span> Purchase Order {purchaseOrderNumber}</p>
              <p><span className="font-medium">Attachment:</span> {purchaseOrderNumber}.pdf</p>
              {!recipient && <a className="text-[#24465F] underline" href="/procurement/vendors">Update vendor email</a>}
            </div>
            <label className="block text-sm font-medium">
              Optional message
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={4} maxLength={2000} className="mt-1 w-full resize-y rounded-lg border border-[#E4E0D6] p-3 text-sm" />
            </label>
            <div className="max-h-36 overflow-y-auto rounded-lg border border-[#E4E0D6] p-3 text-xs">
              <h3 className="font-semibold">Delivery history</h3>
              {history.length === 0 ? (
                <p className="mt-2 text-[#64748B]">No email has been queued for this purchase order.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {history.map((entry) => (
                    <li key={entry.id} className="flex justify-between gap-3">
                      <span>{entry.recipient} · {entry.status} · {entry.attempts} attempt(s)</span>
                      <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={sending} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Cancel</button>
          <button type="button" onClick={() => void sendEmail()} disabled={sending || loadingPurchaseOrder || isError || !recipient} className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-2">
            {sending && <Loader2 className="h-4 w-4 animate-spin" />}
            {sending ? (history.length ? 'Resending Email...' : 'Sending Email...') : (history.length ? 'Resend Email' : 'Send Email')}
          </button>
        </div>
      </section>
    </div>
  );
}
