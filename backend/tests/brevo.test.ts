import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailDeliveryStatus } from '@prisma/client';

const { emailDeliveryLogMock, envMock } = vi.hoisted(() => ({
  emailDeliveryLogMock: {
    upsert: vi.fn(),
    update: vi.fn(),
  },
  envMock: {
    BREVO_API_KEY: 'test-key',
    EMAIL_FROM_NAME: 'EnterpriseX Test',
    EMAIL_FROM: 'noreply@example.test',
  },
}));

vi.mock('../src/config/prisma', () => ({
  prisma: { emailDeliveryLog: emailDeliveryLogMock },
}));
vi.mock('../src/config/env', () => ({ env: envMock }));

import { sendTransactionalEmail } from '../src/integrations/brevo';

const input = {
  organizationId: '00000000-0000-4000-8000-000000000001',
  eventType: 'TEST',
  recipient: 'user@example.test',
  templateName: 'test',
  subject: 'Test',
  htmlContent: '<p>Test</p>',
  idempotencyKey: 'outbox:test-event',
};

describe('transactional email delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    emailDeliveryLogMock.upsert.mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000002',
      status: EmailDeliveryStatus.QUEUED,
    });
    emailDeliveryLogMock.update.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks a network failure uncertain instead of retryable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('request timed out')));

    await expect(sendTransactionalEmail(input)).resolves.toMatchObject({
      status: EmailDeliveryStatus.SENDING,
    });
    expect(emailDeliveryLogMock.update).toHaveBeenLastCalledWith({
      where: { id: '00000000-0000-4000-8000-000000000002' },
      data: {
        status: EmailDeliveryStatus.SENDING,
        sanitizedError: 'request timed out',
      },
    });
  });

  it('keeps explicit provider rejections retryable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    await expect(sendTransactionalEmail(input)).resolves.toMatchObject({
      status: EmailDeliveryStatus.FAILED,
    });
    expect(emailDeliveryLogMock.update).toHaveBeenLastCalledWith({
      where: { id: '00000000-0000-4000-8000-000000000002' },
      data: { status: EmailDeliveryStatus.FAILED, sanitizedError: 'Brevo HTTP 503' },
    });
  });
});
