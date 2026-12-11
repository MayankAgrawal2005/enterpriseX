export interface StockableProductSource {
  id: string;
  sku: string;
  name: string;
  productType?: 'SIMPLE' | 'VARIABLE';
  hasVariants?: boolean;
  purchasePricePaise?: number;
  sellingPricePaise?: number;
  taxRate?: { percentage: number };
  unit?: { symbol: string; allowsFractionalQuantity?: boolean };
  availableStock?: number;
  variants?: Array<{
    id: string;
    sku: string;
    variantName: string;
    attributeValues?: Record<string, string>;
    purchasePricePaise?: number;
    sellingPricePaise?: number;
    status?: string;
    availableStock?: number;
  }>;
}

export interface StockableProductOption {
  key: string;
  productId: string;
  variantId: string | null;
  sku: string;
  name: string;
  purchasePricePaise?: number;
  sellingPricePaise?: number;
  taxRatePercent: number;
  unitSymbol: string;
  allowsFractionalQuantity: boolean;
  availableStock?: number;
}

export function getStockableProductOptions(products: StockableProductSource[]): StockableProductOption[] {
  return products.flatMap<StockableProductOption>((product) => {
    const common = {
      productId: product.id,
      taxRatePercent: product.taxRate?.percentage ?? 0,
      unitSymbol: product.unit?.symbol ?? '',
      allowsFractionalQuantity: product.unit?.allowsFractionalQuantity ?? true,
      availableStock: product.availableStock,
    };
    if (product.productType === 'VARIABLE' || product.hasVariants) {
      return (product.variants ?? [])
        .filter((variant) => variant.status !== 'INACTIVE' && variant.status !== 'ARCHIVED')
        .map((variant) => ({
          ...common,
          key: `${product.id}:${variant.id}`,
          variantId: variant.id,
          sku: variant.sku,
          name: `${product.name} — ${variant.variantName}${
            variant.attributeValues
              ? ` (${Object.entries(variant.attributeValues).map(([name, value]) => `${name}: ${value}`).join(', ')})`
              : ''
          }`,
          purchasePricePaise: variant.purchasePricePaise,
          sellingPricePaise: variant.sellingPricePaise,
          availableStock: variant.availableStock,
        }));
    }
    return [{
      ...common,
      key: `${product.id}:`,
      variantId: null,
      sku: product.sku,
      name: product.name,
      purchasePricePaise: product.purchasePricePaise,
      sellingPricePaise: product.sellingPricePaise,
      availableStock: product.availableStock,
    }];
  });
}
