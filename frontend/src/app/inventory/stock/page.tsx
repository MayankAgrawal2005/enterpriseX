'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

interface StockRow {
  id: string;
  sku: string;
  productName: string;
  categoryName: string;
  unitSymbol: string;
  warehouseName: string;
  onHandQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  averageUnitCostPaise: number;
  carryingValuePaise: number;
  reorderLevel: number;
  stockStatus: string;
}

export default function StockOverviewPage() {
  const [search, setSearch] = useState('');
  const { data: items = [] } = useQuery({
    queryKey: [...QUERY_KEYS.stock, search],
    queryFn: () => apiFetch<StockRow[]>(`/inventory/stock?search=${encodeURIComponent(search)}`),
  });

  const totalOnHand = items.reduce((s, i) => s + i.onHandQuantity, 0);
  const totalReserved = items.reduce((s, i) => s + i.reservedQuantity, 0);
  const totalAvailable = items.reduce((s, i) => s + i.availableQuantity, 0);
  const totalValue = items.reduce((s, i) => s + i.carryingValuePaise, 0);
  const lowCount = items.filter((i) => i.stockStatus !== 'IN_STOCK').length;

  return (
    <AppShell title="Stock Overview">
      <div className="space-y-5">
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Total On-Hand</div><div className="text-xl font-bold mt-1">{totalOnHand}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Available Quantity</div><div className="text-xl font-bold mt-1 text-[#287D64]">{totalAvailable}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Reserved Quantity</div><div className="text-xl font-bold mt-1">{totalReserved}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Low / Out of Stock</div><div className="text-xl font-bold mt-1">{lowCount}</div></div>
          <div className="ex-card p-4"><div className="text-xs text-[#64748B]">Total Inventory Value</div><div className="text-xl font-bold mt-1 text-[#24465F]">{formatINR(totalValue)}</div></div>
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search SKU or product..."
          className="px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm w-72"
        />

        <div className="ex-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
              <tr>
                <th className="p-3">SKU</th>
                <th className="p-3">Product</th>
                <th className="p-3">Warehouse</th>
                <th className="p-3">On-Hand</th>
                <th className="p-3">Reserved</th>
                <th className="p-3">Available</th>
                <th className="p-3">Avg Unit Cost</th>
                <th className="p-3">Inventory Value</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {items.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-medium">{r.sku}</td>
                  <td className="p-3">{r.productName}</td>
                  <td className="p-3">{r.warehouseName}</td>
                  <td className="p-3">{r.onHandQuantity} {r.unitSymbol}</td>
                  <td className="p-3">{r.reservedQuantity}</td>
                  <td className="p-3 font-semibold">{r.availableQuantity}</td>
                  <td className="p-3">{formatINR(r.averageUnitCostPaise)}</td>
                  <td className="p-3 font-medium">{formatINR(r.carryingValuePaise)}</td>
                  <td className="p-3"><StatusPill status={r.stockStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
