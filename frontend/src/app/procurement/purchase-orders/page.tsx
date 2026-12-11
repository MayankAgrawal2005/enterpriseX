'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import { SendPurchaseOrderEmailDialog } from '@/components/SendPurchaseOrderEmailDialog';

interface POItem {
  id: string;
  poNumber: string;
  orderDate: string;
  expectedDeliveryDate: string;
  grandTotalPaise: number;
  status: string;
  emailDeliveryStatus: string;
  vendor: { name: string };
  warehouse: { name: string };
}

export default function PurchaseOrdersPage() {
  const qc = useQueryClient();
  const [emailPo, setEmailPo] = useState<POItem | null>(null);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: QUERY_KEYS.purchaseOrders,
    queryFn: () => apiFetch<PaginatedResult<POItem>>('/procurement/purchase-orders'),
  });

  async function issuePo(id: string) {
    setIssuingId(id);
    try {
      await apiFetch(`/procurement/purchase-orders/${id}/issue`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.purchaseOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.incomingOrders });
      toast.success('Purchase Order issued.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to issue PO.');
    } finally {
      setIssuingId(null);
    }
  }

  return (
    <AppShell title="Purchase Orders">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Manage purchase orders, approvals, and vendor issuance.</p>
          <Link href="/procurement/purchase-orders/new" className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Create Purchase Order
          </Link>
        </div>

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">PO Number</th>
                <th className="p-3">Vendor</th>
                <th className="p-3">Order Date</th>
                <th className="p-3">Warehouse</th>
                <th className="p-3">Total Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((po) => (
                <tr key={po.id}>
                  <td className="p-3 font-medium">
                    <Link href={`/procurement/purchase-orders/${po.id}`} className="text-[#24465F] hover:underline">
                      {po.poNumber}
                    </Link>
                  </td>
                  <td className="p-3">{po.vendor.name}</td>
                  <td className="p-3">{new Date(po.orderDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                  <td className="p-3">{po.warehouse.name}</td>
                  <td className="p-3 font-medium">{formatINR(po.grandTotalPaise)}</td>
                  <td className="p-3">
                    <StatusPill status={po.status} />
                    <div className="mt-1 text-[11px] text-[#64748B]">Email: {po.emailDeliveryStatus.replace(/_/g, ' ')}</div>
                  </td>
                  <td className="p-3 space-x-2 text-xs">
                    {po.status === 'APPROVED' && (
                      <button disabled={issuingId !== null} onClick={() => issuePo(po.id)} className="text-[#287D64] font-semibold hover:underline disabled:opacity-50">
                        {issuingId === po.id ? 'Issuing Purchase Order...' : 'Issue Purchase Order'}
                      </button>
                    )}
                    {po.status === 'ISSUED' && (
                      <button onClick={() => setEmailPo(po)} className="text-[#24465F] font-semibold hover:underline">
                        {po.emailDeliveryStatus === 'NOT_SENT' ? 'Send Email' : 'Resend Email'}
                      </button>
                    )}
                    <a
                      href={`/api/v1/procurement/purchase-orders/${po.id}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#24465F] hover:underline"
                    >
                      Download PDF
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {emailPo && (
        <SendPurchaseOrderEmailDialog
          purchaseOrderId={emailPo.id}
          purchaseOrderNumber={emailPo.poNumber}
          onClose={() => setEmailPo(null)}
        />
      )}
    </AppShell>
  );
}
