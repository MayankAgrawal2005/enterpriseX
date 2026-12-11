export interface RazorpayPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface RazorpayPaymentFailure {
  error?: {
    description?: string;
    reason?: string;
  };
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  order_id: string;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
  notes: { invoiceNumber: string };
  theme: { color: string };
  handler: (response: RazorpayPaymentResponse) => void | Promise<void>;
  modal: { ondismiss: () => void };
}

export interface RazorpayCheckoutInstance {
  open(): void;
  on(event: 'payment.failed', callback: (response: RazorpayPaymentFailure) => void): void;
}

export interface RazorpayCheckoutConstructor {
  new (options: RazorpayCheckoutOptions): RazorpayCheckoutInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayCheckoutConstructor;
  }
}

export function createRazorpayCheckoutOptions(
  input: {
    key: string;
    amount: number;
    orderId: string;
    organizationName: string;
    invoiceNumber: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
  },
  handler: RazorpayCheckoutOptions['handler'],
  onDismiss: () => void
): RazorpayCheckoutOptions {
  return {
    key: input.key,
    amount: input.amount,
    currency: 'INR',
    name: input.organizationName,
    description: `Payment for invoice ${input.invoiceNumber}`,
    order_id: input.orderId,
    prefill: {
      name: input.customerName,
      email: input.customerEmail,
      contact: input.customerPhone,
    },
    notes: { invoiceNumber: input.invoiceNumber },
    theme: { color: '#24465F' },
    handler,
    modal: { ondismiss: onDismiss },
  };
}
