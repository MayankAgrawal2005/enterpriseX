import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailDeliveryStatus } from '@prisma/client';

const { prismaMock, sendTransactionalEmailMock } = vi.hoisted(() => ({
  prismaMock: {
    outboxEvent: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
    },
    emailDeliveryLog: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    purchaseOrder: {
      findFirst: vi.fn(),
    },
  },
  sendTransactionalEmailMock: vi.fn(),
}));

vi.mock('../src/config/prisma', () => ({ prisma: prismaMock }));
vi.mock('../src/integrations/brevo', () => ({ sendTransactionalEmail: sendTransactionalEmailMock }));
vi.mock('../src/config/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));
vi.mock('../src/config/env', () => ({ env: { NODE_ENV: 'test', WORKER_MODE: 'disabled' } }));
vi.mock('../src/utils/purchaseOrderPdf', () => ({ generatePurchaseOrderPdf: vi.fn() }));

import { processPendingOutboxEvents } from '../src/integrations/outboxWorker';

const event = {
  id: '00000000-0000-4000-8000-000000000001',
  organizationId: '00000000-0000-4000-8000-000000000002',
  aggregateId: '00000000-0000-4000-8000-000000000003',
  eventType: 'SEND_EMAIL',
  payloadJson: {
    emailEventType: 'VENDOR_PAYMENT_ADVICE',
    recipient: 'vendor@example.test',
    templateName: 'vendor_payment',
    subject: 'Payment Advice',
    htmlContent: '<p>Payment recorded.</p>',
  },
  attempts: 0,
};

describe('outbox worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.outboxEvent.findMany.mockImplementation(({ where }: { where: { status: string } }) =>
      Promise.resolve(where.status === 'PROCESSING' ? [] : [event])
    );
    prismaMock.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
  });

  it('retries generic email events when provider delivery fails', async () => {
    sendTransactionalEmailMock.mockResolvedValue({ status: EmailDeliveryStatus.FAILED });

    await expect(processPendingOutboxEvents()).resolves.toBe(0);

    expect(sendTransactionalEmailMock).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: `outbox:${event.id}`,
    }));
    expect(prismaMock.outboxEvent.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'PENDING',
        attempts: 1,
        lockedAt: null,
      }),
    }));
  });

  it('does not send an event when another worker has already claimed it', async () => {
    prismaMock.outboxEvent.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(processPendingOutboxEvents()).resolves.toBe(0);

    expect(sendTransactionalEmailMock).not.toHaveBeenCalled();
    expect(prismaMock.outboxEvent.updateMany).toHaveBeenCalledTimes(1);
  });
});
