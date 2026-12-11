import { describe, expect, it, vi } from 'vitest';
import { createRazorpayCheckoutOptions } from '../src/lib/razorpay-checkout';

describe('Razorpay Standard Checkout configuration', () => {
  it('uses the server order, exact paise amount, INR and invoice/customer details', () => {
    const handler = vi.fn();
    const onDismiss = vi.fn();
    const options = createRazorpayCheckoutOptions(
      {
        key: 'rzp_test_public',
        amount: 472500,
        orderId: 'order_test_invoice',
        organizationName: 'Style Shirts',
        invoiceNumber: 'SIN-0001',
        customerName: 'City Fashion Store',
        customerEmail: 'customer@example.test',
        customerPhone: '+919876543210',
      },
      handler,
      onDismiss
    );

    expect(options).toMatchObject({
      key: 'rzp_test_public',
      amount: 472500,
      currency: 'INR',
      name: 'Style Shirts',
      description: 'Payment for invoice SIN-0001',
      order_id: 'order_test_invoice',
      prefill: {
        name: 'City Fashion Store',
        email: 'customer@example.test',
        contact: '+919876543210',
      },
    });
    expect(options.handler).toBe(handler);
    expect(options.modal.ondismiss).toBe(onDismiss);
  });
});
