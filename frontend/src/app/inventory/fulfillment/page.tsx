'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface FulfillmentItem {
  id: string;
  salesOrderId: string;
  status: string;
  salesOrder: { orderNumber: string; customer: { name: string } };
  warehouse: { name: string };
  lines: Array<{ id: string; salesOrderLineId: string; orderedQuantity: string; pickedQuantity: string; packedQuantity: string }>;
}

export default function SalesFulfillmentPage() {
  const qc = useQueryClient();
  const [processing, setProcessing] = useState<{ id: string; action: 'pick' | 'pack' | 'ship' } | null>(null);
  const { data: items = [] } = useQuery({
    queryKey: QUERY_KEYS.fulfillments,
    queryFn: () => apiFetch<FulfillmentItem[]>('/sales/fulfillments'),
  });

  async function completePicking(f: FulfillmentItem) {
    if (processing) return;
    setProcessing({ id: f.id, action: 'pick' });
    try {
      await apiFetch(`/sales/fulfillments/${f.id}/pick`, {
        method: 'POST',
        body: JSON.stringify({
          lines: f.lines.map((l) => ({ lineId: l.id, pickedQuantity: Number(l.orderedQuantity) })),
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.fulfillments });
      toast.success('Picking completed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Picking failed.');
    } finally {
      setProcessing(null);
    }
  }

  async function packItems(f: FulfillmentItem) {
    if (processing) return;
    setProcessing({ id: f.id, action: 'pack' });
    try {
      await apiFetch(`/sales/fulfillments/${f.id}/pack`, {
        method: 'POST',
        body: JSON.stringify({
          numberOfPackages: 1,
          lines: f.lines.map((l) => ({ lineId: l.id, packedQuantity: Number(l.pickedQuantity) })),
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.fulfillments });
      toast.success('Items packed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Packing failed.');
    } finally {
      setProcessing(null);
    }
  }

  async function createShipment(f: FulfillmentItem) {
    if (processing) return;
    setProcessing({ id: f.id, action: 'ship' });
    try {
      await apiFetch('/sales/shipments', {
        method: 'POST',
        body: JSON.stringify({
          salesOrderId: f.salesOrderId,
          fulfillmentId: f.id,
          carrierName: 'Demo Transport',
          trackingNumber: `TRK-${Date.now().toString().slice(-6)}`,
          numberOfPackages: 1,
          lines: f.lines.map((l) => ({ salesOrderLineId: l.salesOrderLineId, dispatchQuantity: Number(l.packedQuantity) })),
        }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.shipments });
      toast.success('Shipment draft created. Go to Shipments to dispatch.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create shipment.');
    } finally {
      setProcessing(null);
    }
  }

  return (
    <AppShell title="Sales Fulfillment">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr><th className="p-3">Sales Order</th><th className="p-3">Customer</th><th className="p-3">Warehouse</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {items.map((f) => (
              <tr key={f.id}>
                <td className="p-3 font-medium">{f.salesOrder.orderNumber}</td>
                <td className="p-3">{f.salesOrder.customer.name}</td>
                <td className="p-3">{f.warehouse.name}</td>
                <td className="p-3"><StatusPill status={f.status} /></td>
                <td className="p-3 space-x-2 text-xs">
                  {f.status === 'PENDING' && <button disabled={Boolean(processing)} onClick={() => completePicking(f)} className="text-[#24465F] font-semibold hover:underline disabled:opacity-50">{processing?.id === f.id ? 'Completing Picking...' : 'Complete Picking'}</button>}
                  {f.status === 'PICKED' && <button disabled={Boolean(processing)} onClick={() => packItems(f)} className="text-[#24465F] font-semibold hover:underline disabled:opacity-50">{processing?.id === f.id ? 'Packing Items...' : 'Pack Items'}</button>}
                  {f.status === 'PACKED' && <button disabled={Boolean(processing)} onClick={() => createShipment(f)} className="text-[#287D64] font-semibold hover:underline disabled:opacity-50">{processing?.id === f.id ? 'Creating Shipment...' : 'Create Shipment'}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
