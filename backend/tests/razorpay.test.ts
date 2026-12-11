import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const providerMocks = vi.hoisted(() => ({
  orderCreate: vi.fn(),
  orderFetch: vi.fn(),
  paymentFetch: vi.fn(),
}));

vi.mock('razorpay', () => ({
  default: class RazorpayMock {
    orders = {
      create: providerMocks.orderCreate,
      fetch: providerMocks.orderFetch,
    };
    payments = { fetch: providerMocks.paymentFetch };
  },
}));

async function loadIntegration(overrides: Record<string, string> = {}) {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5433/enterprisex_test';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-minimum-32-chars';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-minimum-32-chars';
  process.env.RAZORPAY_ENABLED = 'true';
  process.env.PAYMENT_MODE = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_public';
  process.env.RAZORPAY_KEY_SECRET = 'test-razorpay-secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'test-webhook-secret';
  Object.assign(process.env, overrides);
  vi.resetModules();
  return import('../src/integrations/razorpay');
}

describe('Razorpay Test Mode integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a provider order with the invoice amount and association notes', async () => {
    providerMocks.orderCreate.mockResolvedValue({
      id: 'order_test_472500',
      amount: 472500,
      currency: 'INR',
    });
    const razorpay = await loadIntegration();

    await expect(
      razorpay.createRazorpayTestOrder({
        amountPaise: 472500,
        receipt: 'SIN-0001',
        notes: { salesInvoiceId: 'invoice-1' },
      })
    ).resolves.toEqual({
      id: 'order_test_472500',
      amount: 472500,
      currency: 'INR',
      isTestMode: true,
    });
    expect(providerMocks.orderCreate).toHaveBeenCalledWith({
      amount: 472500,
      currency: 'INR',
      receipt: 'SIN-0001',
      notes: { salesInvoiceId: 'invoice-1' },
    });
  });

  it('never creates a live order and refuses checkout when credentials are not Test Mode', async () => {
    const razorpay = await loadIntegration({ PAYMENT_MODE: 'live', RAZORPAY_KEY_ID: 'rzp_live_public' });

    expect(razorpay.isRazorpayConfigured()).toBe(false);
    expect(() => razorpay.getRazorpayTestKeyId()).toThrow('Razorpay Test Mode checkout is not configured.');
    await expect(
      razorpay.createRazorpayTestOrder({ amountPaise: 472500, receipt: 'SIN-0001' })
    ).rejects.toThrow('Razorpay Test Mode checkout is not configured.');
    expect(providerMocks.orderCreate).not.toHaveBeenCalled();
  });

  it('safely validates valid and malformed payment and webhook signatures', async () => {
    const razorpay = await loadIntegration();
    const paymentSignature = crypto
      .createHmac('sha256', 'test-razorpay-secret')
      .update('order_test_1|pay_test_1')
      .digest('hex');
    const body = Buffer.from('{"event":"payment.captured"}');
    const webhookSignature = crypto
      .createHmac('sha256', 'test-webhook-secret')
      .update(body)
      .digest('hex');

    expect(
      razorpay.verifyRazorpayPaymentSignature({
        orderId: 'order_test_1',
        paymentId: 'pay_test_1',
        signature: paymentSignature,
      })
    ).toBe(true);
    expect(
      razorpay.verifyRazorpayPaymentSignature({
        orderId: 'order_test_1',
        paymentId: 'pay_test_1',
        signature: 'invalid',
      })
    ).toBe(false);
    expect(razorpay.verifyRazorpayWebhookSignature(body, webhookSignature)).toBe(true);
    expect(razorpay.verifyRazorpayWebhookSignature(body, 'invalid')).toBe(false);
  });

  it('fetches payment and order status only through the configured Test Mode client', async () => {
    providerMocks.paymentFetch.mockResolvedValue({ id: 'pay_test_1', status: 'captured' });
    providerMocks.orderFetch.mockResolvedValue({ id: 'order_test_1', status: 'paid' });
    const razorpay = await loadIntegration();

    await expect(razorpay.fetchRazorpayTestPayment('pay_test_1')).resolves.toMatchObject({
      id: 'pay_test_1',
      status: 'captured',
    });
    await expect(razorpay.fetchRazorpayTestOrder('order_test_1')).resolves.toMatchObject({
      id: 'order_test_1',
      status: 'paid',
    });
    expect(providerMocks.paymentFetch).toHaveBeenCalledWith('pay_test_1');
    expect(providerMocks.orderFetch).toHaveBeenCalledWith('order_test_1');
  });
});
