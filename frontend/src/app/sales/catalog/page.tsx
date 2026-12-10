'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, QUERY_KEYS } from '@/lib/api';

interface CatalogProduct {
  id: string;
  sku: string;
  name: string;
  category: { name: string };
  unit: { symbol: string };
  taxRate: { name: string };
  sellingPricePaise: number;
  availableStock: number;
}

export default function ProductCatalogPage() {
  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.products, 'catalog'],
    queryFn: () => apiFetch<PaginatedResult<CatalogProduct>>('/master/products?activeOnly=true&pageSize=50'),
  });

  return (
    <AppShell title="Product Catalog">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {(data?.items ?? []).map((p) => (
          <div key={p.id} className="ex-card p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs text-[#64748B]">
                <span>{p.sku}</span>
                <span>{p.category.name}</span>
              </div>
              <h3 className="font-semibold text-base text-[#202C36]">{p.name}</h3>
              <div className="text-xl font-bold text-[#24465F]">{formatINR(p.sellingPricePaise)}</div>
              <div className="text-xs text-[#64748B]">{p.taxRate.name} | Available: <strong className="text-[#287D64]">{p.availableStock} {p.unit.symbol}</strong></div>
            </div>
            <div className="flex gap-2 pt-2 border-t border-[#E4E0D6]">
              <Link href={`/sales/orders/new?productId=${p.id}`} className="ex-btn-primary px-3 py-1.5 text-xs font-medium flex-1 text-center">
                Add to Sales Order
              </Link>
            </div>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
