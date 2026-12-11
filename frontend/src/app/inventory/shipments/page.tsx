'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface ShipmentItem {
  id: string;
  shipmentNumber: string;
  carrierName: string;
  trackingNumber: string | null;
  totalCogsPaise: number;
  status: string;
  salesOrder: { orderNumber: string; customer: { name: string } };
}

export default function ShipmentsPage() {
  const qc = useQueryClient();
  const [processingId, setProcessingId] = useState<string | null>(null);
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.shipments,
    queryFn: () => apiFetch<ShipmentItem[]>('/sales/shipments'),
  });

  async function action(id: string, op: 'dispatch' | 'deliver' | 'cancel') {
    if (processingId) return;
    if (op === 'cancel') {
      const reason = window.prompt('Enter a reason for cancelling this undispatched draft shipment:')?.trim();
      if (!reason) return;
      setProcessingId(id);
      try {
        await apiFetch(`/sales/shipments/${id}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        await Promise.all([
          qc.invalidateQueries({ queryKey: QUERY_KEYS.shipments }),
          qc.invalidateQueries({ queryKey: QUERY_KEYS.fulfillments }),
        ]);
        toast.success('Draft shipment cancelled.');
      } catch (err) {
        toast.error(err instanceof ApiClientError ? err.message : 'Shipment cancellation failed.');
      } finally {
        setProcessingId(null);
      }
      return;
    }
    setProcessingId(id);
    try {
      await apiFetch(`/sales/shipments/${id}/${op}`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.shipments });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stock });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success(op === 'dispatch' ? 'Shipment dispatched and COGS posted.' : 'Shipment marked delivered.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Action failed.');
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <AppShell title="Shipments">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Shipment #</th><th className="p-3">Sales Order</th><th className="p-3">Customer</th><th className="p-3">Carrier</th><th className="p-3">COGS</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {items.map((s) => (
              <tr key={s.id}>
                <td className="p-3 font-medium">{s.shipmentNumber}</td>
                <td className="p-3">{s.salesOrder.orderNumber}</td>
                <td className="p-3">{s.salesOrder.customer.name}</td>
                <td className="p-3">{s.carrierName} {s.trackingNumber ? `(${s.trackingNumber})` : ''}</td>
                <td className="p-3">{formatINR(s.totalCogsPaise)}</td>
                <td className="p-3"><StatusPill status={s.status} /></td>
                <td className="p-3 space-x-2 text-xs">
                  {s.status === 'DRAFT' && (
                    <>
                      <button disabled={Boolean(processingId)} onClick={() => action(s.id, 'dispatch')} className="text-[#287D64] font-semibold hover:underline disabled:opacity-50">
                        {processingId === s.id ? 'Processing...' : 'Dispatch Shipment'}
                      </button>
                      <button disabled={Boolean(processingId)} onClick={() => action(s.id, 'cancel')} className="text-[#991B1B] font-semibold hover:underline disabled:opacity-50">
                        {processingId === s.id ? 'Processing...' : 'Cancel Draft'}
                      </button>
                    </>
                  )}
                  {s.status === 'DISPATCHED' && <button disabled={Boolean(processingId)} onClick={() => action(s.id, 'deliver')} className="text-[#24465F] font-semibold hover:underline disabled:opacity-50">{processingId === s.id ? 'Processing...' : 'Mark Delivered'}</button>}
                  <a href={`/api/v1/sales/shipments/${s.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">Delivery Note</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
