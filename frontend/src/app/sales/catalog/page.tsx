'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, QUERY_KEYS } from '@/lib/api';
import { getStockableProductOptions } from '@/lib/stockable-products';

interface CatalogProduct {
  id: string;
  sku: string;
  name: string;
  productType?: 'SIMPLE' | 'VARIABLE';
  hasVariants?: boolean;
  category: { name: string };
  unit: { symbol: string; allowsFractionalQuantity: boolean };
  taxRate: { name: string; percentage: number };
  sellingPricePaise: number;
  availableStock: number;
  variants?: Array<{
    id: string;
    sku: string;
    variantName: string;
    attributeValues?: Record<string, string>;
    sellingPricePaise: number;
    status: string;
    availableStock: number;
  }>;
}

export default function ProductCatalogPage() {
  const { data } = useQuery({
    queryKey: [...QUERY_KEYS.products, 'catalog'],
    queryFn: () => apiFetch<PaginatedResult<CatalogProduct>>('/master/products?activeOnly=true&pageSize=50'),
  });
  const options = getStockableProductOptions(data?.items ?? []);
  const productsById = new Map((data?.items ?? []).map((product) => [product.id, product]));

  return (
    <AppShell title="Product Catalog">
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {options.map((option) => {
          const product = productsById.get(option.productId);
          if (!product) return null;
          return (
          <div key={option.key} className="ex-card p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs text-[#64748B]">
                <span>{option.sku}</span>
                <span>{product.category.name}</span>
              </div>
              <h3 className="font-semibold text-base text-[#202C36]">{option.name}</h3>
              <div className="text-xl font-bold text-[#24465F]">
                {option.sellingPricePaise === undefined ? 'Price unavailable' : formatINR(option.sellingPricePaise)}
              </div>
              <div className="text-xs text-[#64748B]">
                {product.taxRate.name} ({option.taxRatePercent}%) | Available:{' '}
                <strong className="text-[#287D64]">{option.availableStock ?? 0} {option.unitSymbol}</strong>
              </div>
            </div>
            <div className="flex gap-2 pt-2 border-t border-[#E4E0D6]">
              <Link href={`/sales/orders/new?productId=${option.productId}&variantId=${option.variantId ?? ''}`} className="ex-btn-primary px-3 py-1.5 text-xs font-medium flex-1 text-center">
                Add to Sales Order
              </Link>
            </div>
          </div>
          );
        })}
      </div>
    </AppShell>
  );
}
