'use client';

import React, { useId, useState } from 'react';
import { formatINR } from '@enterprisex/shared';
import { StockableProductOption } from '@/lib/stockable-products';

interface StockableProductSelectProps {
  label: string;
  options: StockableProductOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  disabledKeys?: string[];
  priceMode?: 'purchase' | 'selling' | 'none';
  showAvailability?: boolean;
}

export function StockableProductSelect({
  label,
  options,
  value,
  onChange,
  className = '',
  required = true,
  disabled = false,
  disabledKeys = [],
  priceMode = 'none',
  showAvailability = true,
}: StockableProductSelectProps) {
  const id = useId();
  const [search, setSearch] = useState('');
  const matchingOptions = options.filter((option) =>
    `${option.sku} ${option.name}`.toLowerCase().includes(search.trim().toLowerCase())
  );
  const selected = options.find((option) => option.key === value);
  const visibleOptions = selected && !matchingOptions.some((option) => option.key === selected.key)
    ? [selected, ...matchingOptions]
    : matchingOptions;

  function optionLabel(option: StockableProductOption) {
    const price = priceMode === 'selling'
      ? option.sellingPricePaise
      : priceMode === 'purchase'
        ? option.purchasePricePaise
        : undefined;
    const priceText = price === undefined
      ? ''
      : ` · ${priceMode === 'purchase' ? 'Reference cost' : 'Selling price'} ${formatINR(price)}`;
    const stockText = !showAvailability || option.availableStock === undefined ? '' : ` · Available ${option.availableStock}`;
    return `${option.sku} — ${option.name}${priceText}${stockText}`;
  }

  return (
    <div className={className}>
      <label htmlFor={`${id}-search`} className="block text-xs font-medium">{label}</label>
      <input
        id={`${id}-search`}
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by product name or SKU"
        aria-label={`Search ${label}`}
        disabled={disabled}
        className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
      />
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        disabled={disabled}
        required={required}
        className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
      >
        <option value="">Select stockable SKU</option>
        {visibleOptions.map((option) => (
          <option key={option.key} value={option.key} disabled={disabledKeys.includes(option.key)}>
            {optionLabel(option)}
          </option>
        ))}
      </select>
    </div>
  );
}
