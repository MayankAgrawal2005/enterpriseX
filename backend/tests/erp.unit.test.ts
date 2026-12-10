import { describe, it, expect } from 'vitest';
import {
  calculateLineAmounts,
  formatINR,
  paiseToRupees,
  rupeesToPaise,
  SIDEBAR_NAVIGATION,
  RoleEnum,
} from '@enterprisex/shared';
import { encryptSensitive, decryptSensitive, maskAccountNumber, sha256Hex } from '../src/utils/crypto';

describe('EnterpriseX Money & Tax Precision', () => {
  it('converts rupees to exact integer paise without floating point drift', () => {
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(rupeesToPaise('2000.50')).toBe(200050);
    expect(paiseToRupees(2360000)).toBe(23600);
    expect(formatINR(2360000)).toContain('23,600.00');
  });

  it('calculates intra-state CGST/SGST and inter-state IGST accurately', () => {
    const intra = calculateLineAmounts({
      quantity: 10,
      unitPricePaise: 200000,
      taxRatePercent: 18,
      isInterState: false,
    });
    expect(intra.taxablePaise).toBe(2000000);
    expect(intra.cgstPaise).toBe(180000);
    expect(intra.sgstPaise).toBe(180000);
    expect(intra.igstPaise).toBe(0);
    expect(intra.totalPaise).toBe(2360000);

    const inter = calculateLineAmounts({
      quantity: 5,
      unitPricePaise: 300000,
      taxRatePercent: 18,
      isInterState: true,
    });
    expect(inter.taxablePaise).toBe(1500000);
    expect(inter.igstPaise).toBe(270000);
    expect(inter.totalPaise).toBe(1770000);
  });

  it('caps fixed discount at gross amount', () => {
    const calc = calculateLineAmounts({
      quantity: 1,
      unitPricePaise: 10000,
      discountType: 'FIXED',
      discountValue: 50000,
      taxRatePercent: 18,
      isInterState: false,
    });
    expect(calc.taxablePaise).toBe(0);
    expect(calc.totalPaise).toBe(0);
  });
});

describe('Security, Crypto & Role Navigation Contracts', () => {
  it('encrypts, decrypts, and masks sensitive bank account numbers', () => {
    const raw = '123456789012';
    const enc = encryptSensitive(raw);
    expect(enc).not.toContain(raw);
    expect(decryptSensitive(enc)).toBe(raw);
    expect(maskAccountNumber(raw)).toBe('********9012');
  });

  it('hashes tokens deterministically with SHA-256', () => {
    const h1 = sha256Hex('token-abc');
    const h2 = sha256Hex('token-abc');
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });

  it('defines sidebar navigation for all 7 exact roles (6 org + Platform Super Admin)', () => {
    const roles = Object.values(RoleEnum);
    expect(roles).toHaveLength(7);
    for (const r of roles) {
      expect(SIDEBAR_NAVIGATION[r].length).toBeGreaterThan(5);
      expect(SIDEBAR_NAVIGATION[r][0].href).toBe(
        r === RoleEnum.PLATFORM_SUPER_ADMIN ? '/platform/dashboard' : '/dashboard'
      );
    }
  });
});
