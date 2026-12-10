'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

interface IncomingPo {
  id: string;
  poNumber: string;
  expectedDeliveryDate: string;
  status: string;
  vendor: { name: string };
  warehouse: { name: string };
  lines: Array<{ orderedQuantity: string; receivedQuantity: string }>;
}

export default function IncomingOrdersPage() {
  const { data: orders = [] } = useQuery({
    queryKey: QUERY_KEYS.incomingOrders,
    queryFn: () => apiFetch<IncomingPo[]>('/inventory/incoming-orders'),
  });

  return (
    <AppShell title="Incoming Purchase Orders">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr>
              <th className="p-3">PO Number</th>
              <th className="p-3">Vendor</th>
              <th className="p-3">Warehouse</th>
              <th className="p-3">Ordered Qty</th>
              <th className="p-3">Received Qty</th>
              <th className="p-3">Remaining Qty</th>
              <th className="p-3">Status</th>
              <th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {orders.length === 0 ? (
              <tr><td colSpan={8} className="p-6 text-center text-[#64748B]">No incoming purchase orders awaiting receipt.</td></tr>
            ) : (
              orders.map((po) => {
                const ordered = po.lines.reduce((s, l) => s + Number(l.orderedQuantity), 0);
                const received = po.lines.reduce((s, l) => s + Number(l.receivedQuantity), 0);
                return (
                  <tr key={po.id}>
                    <td className="p-3 font-medium">{po.poNumber}</td>
                    <td className="p-3">{po.vendor.name}</td>
                    <td className="p-3">{po.warehouse.name}</td>
                    <td className="p-3">{ordered}</td>
                    <td className="p-3">{received}</td>
                    <td className="p-3 font-semibold">{ordered - received}</td>
                    <td className="p-3"><StatusPill status={po.status} /></td>
                    <td className="p-3">
                      <Link
                        href={`/inventory/goods-receipts/new?poId=${po.id}`}
                        className="ex-btn-emerald px-3 py-1.5 text-xs font-medium inline-block"
                      >
                        Receive Goods
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
