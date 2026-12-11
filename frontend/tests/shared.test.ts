import { describe, it, expect } from 'vitest';
import { formatINR, ROLE_DISPLAY_NAMES, SIDEBAR_NAVIGATION } from '@enterprisex/shared';
import { getStockableProductOptions } from '../src/lib/stockable-products';

describe('Frontend Shared Contracts', () => {
  it('formats INR currency properly', () => {
    expect(formatINR(50000000)).toContain('5,00,000.00');
  });

  it('maps all 6 role display names', () => {
    expect(ROLE_DISPLAY_NAMES.ERP_ADMIN).toBe('ERP Administrator');
    expect(ROLE_DISPLAY_NAMES.DEPARTMENT_MANAGER).toBe('Department Manager');
    expect(SIDEBAR_NAVIGATION.FINANCE_OFFICER.some((n) => n.href === '/finance/accounts')).toBe(true);
  });

  it('flattens active variants into stockable SKU options without exposing a variable parent SKU', () => {
    const options = getStockableProductOptions([
      {
        id: 'variable-product',
        sku: 'PARENT',
        name: 'Widget',
        productType: 'VARIABLE',
        taxRate: { percentage: 18 },
        unit: { symbol: 'pcs', allowsFractionalQuantity: false },
        variants: [
          { id: 'variant-active', sku: 'WIDGET-RED', variantName: 'Red', attributeValues: { Color: 'Red', Size: 'M' }, status: 'ACTIVE', sellingPricePaise: 1200, availableStock: 4 },
          { id: 'variant-inactive', sku: 'WIDGET-OLD', variantName: 'Old', status: 'INACTIVE', sellingPricePaise: 900, availableStock: 0 },
        ],
      },
      {
        id: 'simple-product',
        sku: 'SIMPLE',
        name: 'Simple item',
        productType: 'SIMPLE',
        sellingPricePaise: 500,
      },
    ]);

    expect(options.map((option) => option.sku)).toEqual(['WIDGET-RED', 'SIMPLE']);
    expect(options[0].name).toContain('Color: Red, Size: M');
    expect(options[0]).toMatchObject({
      productId: 'variable-product',
      variantId: 'variant-active',
      availableStock: 4,
      allowsFractionalQuantity: false,
    });
    expect(options[1]).toMatchObject({ productId: 'simple-product', variantId: null });
  });
});
