'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface GrnItem {
  id: string;
  grnNumber: string;
  receiptDate: string;
  deliveryNoteNumber: string;
  totalAcceptedPaise: number;
  status: string;
  vendor: { name: string };
  warehouse: { name: string };
  purchaseOrder: { poNumber: string };
}

export default function GoodsReceiptsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.goodsReceipts,
    queryFn: () => apiFetch<PaginatedResult<GrnItem>>('/inventory/goods-receipts'),
  });

  async function postGrn(id: string) {
    try {
      await apiFetch(`/inventory/goods-receipts/${id}/post`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.goodsReceipts });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stock });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.stockLedger });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.incomingOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      toast.success('Goods receipt posted to inventory and ledger.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to post goods receipt.');
    }
  }

  return (
    <AppShell title="Goods Receipts">
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-[#64748B]">Record and post incoming deliveries against purchase orders.</p>
          <Link href="/inventory/goods-receipts/new" className="ex-btn-primary px-4 py-2 text-sm font-medium">
            Create Goods Receipt
          </Link>
        </div>
        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">GRN #</th>
                <th className="p-3">PO #</th>
                <th className="p-3">Vendor</th>
                <th className="p-3">Warehouse</th>
                <th className="p-3">Delivery Note</th>
                <th className="p-3">Accepted Value</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {(data?.items ?? []).map((g) => (
                <tr key={g.id}>
                  <td className="p-3 font-medium">{g.grnNumber}</td>
                  <td className="p-3">{g.purchaseOrder.poNumber}</td>
                  <td className="p-3">{g.vendor.name}</td>
                  <td className="p-3">{g.warehouse.name}</td>
                  <td className="p-3">{g.deliveryNoteNumber}</td>
                  <td className="p-3">{formatINR(g.totalAcceptedPaise)}</td>
                  <td className="p-3"><StatusPill status={g.status} /></td>
                  <td className="p-3 space-x-2 text-xs">
                    {g.status === 'DRAFT' && (
                      <button onClick={() => postGrn(g.id)} className="text-[#287D64] font-semibold hover:underline">
                        Post Goods Receipt
                      </button>
                    )}
                    <a href={`/api/v1/inventory/goods-receipts/${g.id}/pdf`} target="_blank" rel="noreferrer" className="text-[#24465F] hover:underline">
                      PDF
                    </a>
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
