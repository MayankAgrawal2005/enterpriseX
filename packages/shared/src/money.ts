/**
 * All monetary amounts in EnterpriseX are stored and calculated in integer paise (1 INR = 100 paise)
 * to eliminate JavaScript floating-point rounding errors.
 */

export function rupeesToPaise(rupees: number | string): number {
  const num = typeof rupees === 'string' ? Number(rupees) : rupees;
  if (!Number.isFinite(num)) {
    throw new Error('Invalid monetary amount');
  }
  return Math.round(num * 100);
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export interface LineTaxCalculation {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
  totalPaise: number;
}

export function calculateLineAmounts(params: {
  quantity: number;
  unitPricePaise: number;
  discountType?: 'PERCENTAGE' | 'FIXED' | null;
  discountValue?: number;
  taxRatePercent: number;
  isInterState: boolean;
}): LineTaxCalculation {
  const { quantity, unitPricePaise, discountType, discountValue = 0, taxRatePercent, isInterState } = params;
  const grossPaise = Math.round(quantity * unitPricePaise);

  let discountPaise = 0;
  if (discountType === 'PERCENTAGE') {
    discountPaise = Math.round((grossPaise * discountValue) / 100);
  } else if (discountType === 'FIXED') {
    discountPaise = Math.round(discountValue);
  }
  if (discountPaise > grossPaise) {
    discountPaise = grossPaise;
  }

  const taxablePaise = grossPaise - discountPaise;
  const taxPaise = Math.round((taxablePaise * taxRatePercent) / 100);

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isInterState) {
    igstPaise = taxPaise;
  } else {
    cgstPaise = Math.floor(taxPaise / 2);
    sgstPaise = taxPaise - cgstPaise;
  }

  return {
    grossPaise,
    discountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    taxPaise,
    totalPaise: taxablePaise + taxPaise,
  };
}
