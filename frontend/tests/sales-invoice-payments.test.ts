import { describe, expect, it } from 'vitest';
import { getCurrentPaymentLink } from '../src/lib/sales-invoice-payments';

const now = new Date('2026-12-11T10:00:00.000Z');

describe('sales invoice payment link selection', () => {
  it('selects only the newest active, unexpired link within the outstanding balance', () => {
    const links = [
      {
        id: 'expired',
        status: 'EXPIRED',
        amountPaise: 472500,
        expiresAt: '2026-12-10T10:00:00.000Z',
        createdAt: '2026-12-10T08:00:00.000Z',
      },
      {
        id: 'oversized',
        status: 'ACTIVE',
        amountPaise: 500000,
        expiresAt: '2026-12-12T10:00:00.000Z',
        createdAt: '2026-12-11T09:00:00.000Z',
      },
      {
        id: 'valid-older',
        status: 'ACTIVE',
        amountPaise: 472500,
        expiresAt: '2026-12-12T10:00:00.000Z',
        createdAt: '2026-12-11T08:00:00.000Z',
      },
      {
        id: 'valid-newest',
        status: 'ACTIVE',
        amountPaise: 472500,
        expiresAt: '2026-12-12T10:00:00.000Z',
        createdAt: '2026-12-11T09:30:00.000Z',
      },
    ];

    expect(getCurrentPaymentLink(links, 472500, now)?.id).toBe('valid-newest');
  });

  it('does not expose a payable link for a fully settled invoice', () => {
    const links = [
      {
        id: 'active',
        status: 'ACTIVE',
        amountPaise: 100,
        expiresAt: '2026-12-12T10:00:00.000Z',
        createdAt: '2026-12-11T09:30:00.000Z',
      },
    ];

    expect(getCurrentPaymentLink(links, 0, now)).toBeUndefined();
  });
});
