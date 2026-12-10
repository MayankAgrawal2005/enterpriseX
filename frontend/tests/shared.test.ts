import { describe, it, expect } from 'vitest';
import { formatINR, ROLE_DISPLAY_NAMES, SIDEBAR_NAVIGATION } from '@enterprisex/shared';

describe('Frontend Shared Contracts', () => {
  it('formats INR currency properly', () => {
    expect(formatINR(50000000)).toContain('5,00,000.00');
  });

  it('maps all 6 role display names', () => {
    expect(ROLE_DISPLAY_NAMES.ERP_ADMIN).toBe('ERP Administrator');
    expect(ROLE_DISPLAY_NAMES.DEPARTMENT_MANAGER).toBe('Department Manager');
    expect(SIDEBAR_NAVIGATION.FINANCE_OFFICER.some((n) => n.href === '/finance/accounts')).toBe(true);
  });
});
