'use client';

import React, { useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { SendPurchaseOrderEmailDialog } from '@/components/SendPurchaseOrderEmailDialog';

interface PoDetail {
  id: string;
  poNumber: string;
  status: string;
  grandTotalPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  vendor: { name: string; code: string; email?: string | null };
  warehouse: { name: string };
  requisition: { id: string; requisitionNumber: string } | null;
  lines: Array<{ id: string; skuSnapshot: string; description: string; orderedQuantity: string; receivedQuantity: string; unitPricePaise: number; lineTotalPaise: number }>;
}

export default function PurchaseOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [emailOpen, setEmailOpen] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const { data: po, isLoading, isError } = useQuery({
    queryKey: ['purchase-order', id],
    queryFn: () => apiFetch<PoDetail>(`/procurement/purchase-orders/${id}`),
  });

  async function issue() {
    setIssuing(true);
    try {
      await apiFetch(`/procurement/purchase-orders/${id}/issue`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['purchase-order', id] });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.purchaseOrders });
      toast.success('Purchase Order issued.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to issue PO.');
    } finally {
      setIssuing(false);
    }
  }

  return (
    <AppShell title={po ? `Purchase Order ${po.poNumber}` : 'Purchase Order'}>
      {isLoading ? (
        <div className="ex-card p-6 animate-pulse text-sm text-[#64748B]">Loading Purchase Order details...</div>
      ) : isError ? (
        <div className="ex-card p-6 text-sm text-[#991B1B]">Unable to load Purchase Order details.</div>
      ) : po && (
        <div className="space-y-4">
          <div className="ex-card p-5 flex flex-wrap justify-between items-center gap-4">
            <div>
              <div className="text-lg font-bold">{po.poNumber}</div>
              <div className="text-xs text-[#64748B]">{po.vendor.name} | {po.warehouse.name}</div>
              {po.requisition && (
                <div className="mt-1 text-xs">
                  Linked Purchase Requisition:{' '}
                  <a href={`/procurement/requisitions?search=${encodeURIComponent(po.requisition.requisitionNumber)}`} className="font-semibold text-[#24465F] underline">
                    {po.requisition.requisitionNumber}
                  </a>
                </div>
              )}
            </div>
            <div className="flex items-center gap-3">
              <StatusPill status={po.status} />
              {po.status === 'APPROVED' && (
                <button disabled={issuing} onClick={issue} className="ex-btn-emerald px-4 py-2 text-xs font-semibold disabled:opacity-50">
                  {issuing ? 'Issuing Purchase Order...' : 'Issue Purchase Order'}
                </button>
              )}
              {po.status === 'ISSUED' && (
                <button onClick={() => setEmailOpen(true)} className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#E4E0D6]">
                  Send / Resend Email
                </button>
              )}
              <a href={`/api/v1/procurement/purchase-orders/${po.id}/pdf`} target="_blank" rel="noreferrer" className="ex-btn-primary px-4 py-2 text-xs font-semibold">
                Download PDF
              </a>
            </div>
          </div>

          <div className="ex-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
                <tr><th className="p-3">SKU</th><th className="p-3">Product</th><th className="p-3">Ordered</th><th className="p-3">Received</th><th className="p-3">Unit Price</th><th className="p-3">Line Total</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D6]">
                {po.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="p-3 font-medium">{l.skuSnapshot}</td>
                    <td className="p-3">{l.description}</td>
                    <td className="p-3">{Number(l.orderedQuantity)}</td>
                    <td className="p-3">{Number(l.receivedQuantity)}</td>
                    <td className="p-3">{formatINR(l.unitPricePaise)}</td>
                    <td className="p-3 font-medium">{formatINR(l.lineTotalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ex-card p-5 max-w-sm ml-auto space-y-1 text-sm">
            <div className="flex justify-between"><span>Taxable Amount</span><span>{formatINR(po.taxablePaise)}</span></div>
            <div className="flex justify-between"><span>CGST</span><span>{formatINR(po.cgstPaise)}</span></div>
            <div className="flex justify-between"><span>SGST</span><span>{formatINR(po.sgstPaise)}</span></div>
            <div className="flex justify-between"><span>IGST</span><span>{formatINR(po.igstPaise)}</span></div>
            <div className="flex justify-between font-bold text-base pt-2 border-t border-[#E4E0D6]"><span>Grand Total</span><span>{formatINR(po.grandTotalPaise)}</span></div>
          </div>
        </div>
      )}
      {emailOpen && po && (
        <SendPurchaseOrderEmailDialog
          purchaseOrderId={po.id}
          purchaseOrderNumber={po.poNumber}
          onClose={() => setEmailOpen(false)}
        />
      )}
    </AppShell>
  );
}
