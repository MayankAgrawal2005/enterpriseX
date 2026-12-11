import crypto from 'crypto';
import Razorpay from 'razorpay';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { ERROR_CODES } from '@enterprisex/shared';

export function isRazorpayConfigured(): boolean {
  return Boolean(
    env.RAZORPAY_ENABLED &&
      env.PAYMENT_MODE === 'test' &&
      env.RAZORPAY_KEY_ID.startsWith('rzp_test_') &&
      env.RAZORPAY_KEY_SECRET
  );
}

export function getRazorpayTestKeyId(): string {
  if (!isRazorpayConfigured()) {
    throw new AppError(
      503,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Razorpay Test Mode checkout is not configured.'
    );
  }
  return env.RAZORPAY_KEY_ID;
}

function createRazorpayClient(): Razorpay {
  getRazorpayTestKeyId();
  return new Razorpay({
    key_id: env.RAZORPAY_KEY_ID,
    key_secret: env.RAZORPAY_KEY_SECRET,
  });
}

export async function createRazorpayTestOrder(params: {
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string; isTestMode: boolean }> {
  if (!isRazorpayConfigured()) {
    throw new AppError(
      503,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Razorpay Test Mode checkout is not configured.'
    );
  }

  const client = createRazorpayClient();
  try {
    const order = await client.orders.create({
      amount: params.amountPaise,
      currency: 'INR',
      receipt: params.receipt,
      notes: params.notes,
    });
    return {
      id: order.id,
      amount: Number(order.amount),
      currency: order.currency,
      isTestMode: true,
    };
  } catch {
    throw new AppError(
      502,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Razorpay could not create the Test Mode order.'
    );
  }
}

export async function fetchRazorpayTestPayment(paymentId: string) {
  try {
    return await createRazorpayClient().payments.fetch(paymentId);
  } catch {
    throw new AppError(
      502,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Razorpay could not verify the payment status.'
    );
  }
}

export async function fetchRazorpayTestOrder(orderId: string) {
  try {
    return await createRazorpayClient().orders.fetch(orderId);
  } catch {
    throw new AppError(
      502,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Razorpay could not verify the order.'
    );
  }
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
}): boolean {
  if (!env.RAZORPAY_KEY_SECRET) {
    throw new AppError(
      503,
      ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      'Razorpay test secret is not configured.'
    );
  }
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');
  const actual = Buffer.from(params.signature, 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return (
    /^[a-f\d]{64}$/i.test(params.signature) &&
    actual.length === expectedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, actual)
  );
}

export function verifyRazorpayWebhookSignature(rawBody: Buffer, signature: string): boolean {
  if (!env.RAZORPAY_WEBHOOK_SECRET) return false;
  if (!/^[a-f\d]{64}$/i.test(signature)) return false;
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
