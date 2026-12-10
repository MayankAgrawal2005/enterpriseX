'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface IncomingPo {
  id: string;
  poNumber: string;
  vendor: { name: string };
  warehouse: { name: string };
  lines: Array<{
    id: string;
    skuSnapshot: string;
    description: string;
    orderedQuantity: string;
    receivedQuantity: string;
  }>;
}

function NewGrnForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const initialPoId = params.get('poId') || '';

  const { data: orders = [] } = useQuery({
    queryKey: QUERY_KEYS.incomingOrders,
    queryFn: () => apiFetch<IncomingPo[]>('/inventory/incoming-orders'),
  });

  const [poId, setPoId] = useState(initialPoId);
  const [deliveryNoteNumber, setDeliveryNoteNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [lineInputs, setLineInputs] = useState<Record<string, { received: number; accepted: number; rejected: number }>>({});
  const [submitting, setSubmitting] = useState(false);

  const selectedPo = orders.find((o) => o.id === poId);

  useEffect(() => {
    if (selectedPo) {
      const next: Record<string, { received: number; accepted: number; rejected: number }> = {};
      for (const l of selectedPo.lines) {
        const rem = Math.max(0, Number(l.orderedQuantity) - Number(l.receivedQuantity));
        next[l.id] = { received: rem, accepted: rem, rejected: 0 };
      }
      setLineInputs(next);
    }
  }, [selectedPo]);

  async function handleSubmit(postImmediately: boolean) {
    if (!selectedPo) return;
    setSubmitting(true);
    try {
      const lines = selectedPo.lines
        .map((l) => {
          const inp = lineInputs[l.id] || { received: 0, accepted: 0, rejected: 0 };
          return {
            purchaseOrderLineId: l.id,
            receivedQuantity: inp.received,
            acceptedQuantity: inp.accepted,
            rejectedQuantity: inp.rejected,
          };
        })
        .filter((l) => l.receivedQuantity > 0);

      await apiFetch('/inventory/goods-receipts', {
        method: 'POST',
        body: JSON.stringify({
          purchaseOrderId: selectedPo.id,
          deliveryNoteNumber,
          vehicleNumber,
          postImmediately,
          lines,
        }),
      });

      await qc.invalidateQueries({ queryKey: QUERY_KEYS.goodsReceipts });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stock });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stockLedger });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.incomingOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });

      toast.success(postImmediately ? 'Goods receipt posted.' : 'Draft goods receipt saved.');
      router.push('/inventory/goods-receipts');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create goods receipt.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="ex-card p-6 max-w-4xl space-y-4">
      <div className="grid sm:grid-cols-3 gap-3">
        <select value={poId} onChange={(e) => setPoId(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required>
          <option value="">Select Purchase Order</option>
          {orders.map((o) => <option key={o.id} value={o.id}>{o.poNumber} — {o.vendor.name}</option>)}
        </select>
        <input placeholder="Vendor Delivery Note Number" value={deliveryNoteNumber} onChange={(e) => setDeliveryNoteNumber(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" required />
        <input placeholder="Vehicle Number (Optional)" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} className="px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
      </div>

      {selectedPo && (
        <table className="w-full text-sm border-t border-[#E4E0D6]">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr>
              <th className="p-2.5">Product</th>
              <th className="p-2.5">Remaining</th>
              <th className="p-2.5">Received</th>
              <th className="p-2.5">Accepted</th>
              <th className="p-2.5">Rejected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {selectedPo.lines.map((l) => {
              const rem = Number(l.orderedQuantity) - Number(l.receivedQuantity);
              const val = lineInputs[l.id] || { received: rem, accepted: rem, rejected: 0 };
              return (
                <tr key={l.id}>
                  <td className="p-2.5">{l.skuSnapshot} — {l.description}</td>
                  <td className="p-2.5">{rem}</td>
                  <td className="p-2.5">
                    <input type="number" value={val.received} onChange={(e) => setLineInputs({ ...lineInputs, [l.id]: { ...val, received: Number(e.target.value) } })} className="w-20 px-2 py-1 border rounded text-xs" />
                  </td>
                  <td className="p-2.5">
                    <input type="number" value={val.accepted} onChange={(e) => setLineInputs({ ...lineInputs, [l.id]: { ...val, accepted: Number(e.target.value) } })} className="w-20 px-2 py-1 border rounded text-xs" />
                  </td>
                  <td className="p-2.5">
                    <input type="number" value={val.rejected} onChange={(e) => setLineInputs({ ...lineInputs, [l.id]: { ...val, rejected: Number(e.target.value) } })} className="w-20 px-2 py-1 border rounded text-xs" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="flex gap-3">
        <button disabled={submitting || !selectedPo} onClick={() => handleSubmit(false)} className="px-4 py-2 text-sm rounded-lg border border-[#E4E0D6]">Save Draft</button>
        <button disabled={submitting || !selectedPo} onClick={() => handleSubmit(true)} className="ex-btn-emerald px-5 py-2 text-sm font-medium">
          {submitting ? 'Posting Goods Receipt...' : 'Post Goods Receipt'}
        </button>
      </div>
    </div>
  );
}

export default function NewGoodsReceiptPage() {
  return (
    <AppShell title="Create Goods Receipt">
      <Suspense fallback={<p className="text-sm">Loading...</p>}>
        <NewGrnForm />
      </Suspense>
    </AppShell>
  );
}
