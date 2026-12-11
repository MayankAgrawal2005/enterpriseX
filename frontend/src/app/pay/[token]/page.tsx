'use client';

import React, { useEffect, useState } from 'react';
import Script from 'next/script';
import { useParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@enterprisex/shared';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';
import {
  createRazorpayCheckoutOptions,
  RazorpayPaymentResponse,
} from '@/lib/razorpay-checkout';

interface PublicPayData {
  organizationName: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  invoiceNumber: string;
  payableAmountPaise: number;
  razorpayOrderId: string | null;
  razorpayKeyId: string | null;
  status: string;
  canPay: boolean;
  expiresAt: string;
  testMode: boolean;
}

type CheckoutState = 'idle' | 'opening' | 'verifying' | 'verification-failed' | 'successful';

export default function PublicPaymentPage() {
  const { token } = useParams<{ token: string }>();
  const queryClient = useQueryClient();
  const [data, setData] = useState<PublicPayData | null>(null);
  const [error, setError] = useState('');
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkFailed, setSdkFailed] = useState(false);
  const [sdkAttempt, setSdkAttempt] = useState(0);
  const [checkoutState, setCheckoutState] = useState<CheckoutState>('idle');
  const [verificationResponse, setVerificationResponse] =
    useState<RazorpayPaymentResponse | null>(null);

  useEffect(() => {
    let active = true;
    if (token) {
      apiFetch<PublicPayData>(`/public/pay/${token}`)
        .then((response) => {
          if (active) setData(response);
        })
        .catch(() => {
          if (active) setError('Payment link is invalid or unavailable.');
        });
    }
    return () => {
      active = false;
    };
  }, [token]);

  async function verifyPayment(response: RazorpayPaymentResponse) {
    setVerificationResponse(response);
    setCheckoutState('verifying');
    setError('');
    try {
      await apiFetch<{ status: string }>(`/public/pay/${token}/verify`, {
        method: 'POST',
        body: JSON.stringify(response),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard }),
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.salesInvoices }),
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.payments }),
      ]);
      setData((current) => (current ? { ...current, status: 'PAID', canPay: false } : current));
      setCheckoutState('successful');
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Payment verification could not be completed.';
      setError(`${message} You can retry verification without submitting another payment.`);
      setCheckoutState('verification-failed');
    }
  }

  function openCheckout() {
    if (!data || !data.razorpayKeyId || !data.razorpayOrderId || !window.Razorpay) {
      setError('Secure checkout is unavailable. Please refresh the page or contact the seller.');
      return;
    }
    const configuredKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    if (configuredKey && configuredKey !== data.razorpayKeyId) {
      setError('The checkout key configuration does not match the payment order.');
      return;
    }

    setError('');
    setCheckoutState('opening');
    try {
      const checkout = new window.Razorpay(
        createRazorpayCheckoutOptions(
          {
            key: data.razorpayKeyId,
            amount: data.payableAmountPaise,
            orderId: data.razorpayOrderId,
            organizationName: data.organizationName,
            invoiceNumber: data.invoiceNumber,
            customerName: data.customerName,
            customerEmail: data.customerEmail,
            customerPhone: data.customerPhone,
          },
          verifyPayment,
          () => setCheckoutState((current) => (current === 'verifying' ? current : 'idle'))
        )
      );
      checkout.on('payment.failed', (response) => {
        setError(
          response.error?.description ||
            response.error?.reason ||
            'The payment failed. You can try again using the secure checkout.'
        );
        setCheckoutState('idle');
      });
      checkout.open();
    } catch {
      setCheckoutState('idle');
      setError('Secure checkout could not be opened. Please try again.');
    }
  }

  const isExpired = data?.status === 'EXPIRED';
  const isUnavailable = data?.status !== 'ACTIVE' && data?.status !== 'PAID';

  return (
    <>
      {data?.canPay && (
        <Script
          id={`razorpay-checkout-${sdkAttempt}`}
          key={sdkAttempt}
          src="https://checkout.razorpay.com/v1/checkout.js"
          strategy="afterInteractive"
          onLoad={() => setSdkReady(true)}
          onError={() => {
            setSdkFailed(true);
            setError('The secure checkout could not be loaded. Check your connection and refresh.');
          }}
        />
      )}
      <div className="min-h-screen bg-[#F7F4EB] flex items-center justify-center p-4">
        <div className="w-full max-w-md ex-card p-8 space-y-5">
          <div className="flex items-center gap-2.5">
            <EnterpriseLogo className="h-8 w-8" />
            <span className="font-bold text-[#24465F]">EnterpriseX Payment</span>
          </div>

          {error && (
            <div aria-live="polite" className="p-3 rounded-lg bg-[#FEE2E2] text-[#991B1B] text-sm">
              {error}
            </div>
          )}
          {!data && !error ? (
            <p className="text-sm text-[#64748B]">Loading payment details...</p>
          ) : !data ? null : (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-[#FEF3C7] text-[#92400E] text-xs font-medium">
                Razorpay Test Mode — Secure Checkout
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Organization</span>
                  <span className="font-medium">{data.organizationName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Customer</span>
                  <span className="font-medium">{data.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Invoice</span>
                  <span className="font-medium">{data.invoiceNumber}</span>
                </div>
                <div className="flex justify-between text-base font-bold pt-2 border-t border-[#E4E0D6]">
                  <span>Payable Amount</span>
                  <span className="text-[#24465F]">{formatINR(data.payableAmountPaise)}</span>
                </div>
                <div className="text-xs text-[#64748B]">
                  Expires: {new Date(data.expiresAt).toLocaleDateString()}
                </div>
              </div>

              {checkoutState === 'successful' ? (
                <div
                  role="status"
                  className="p-3 rounded-lg bg-[#E4F1E9] text-[#287D64] text-sm font-medium text-center"
                >
                  Payment Successful
                </div>
              ) : data.status === 'PAID' ? (
                <div className="p-3 rounded-lg bg-[#E4F1E9] text-[#287D64] text-sm font-medium text-center">
                  Payment already recorded for this invoice.
                </div>
              ) : isExpired ? (
                <div className="p-3 rounded-lg bg-[#FEE2E2] text-[#991B1B] text-sm text-center">
                  This payment link has expired. Contact the seller for a new link.
                </div>
              ) : isUnavailable || !data.canPay ? (
                <div className="p-3 rounded-lg bg-[#F1F5F9] text-[#475569] text-sm text-center">
                  {data.status === 'ACTIVE'
                    ? 'Secure checkout is currently unavailable. Please contact the seller.'
                    : 'This payment link is no longer active.'}
                </div>
              ) : checkoutState === 'verifying' ? (
                <button disabled className="w-full ex-btn-emerald py-2.5 text-sm font-semibold opacity-70">
                  Verifying Payment...
                </button>
              ) : checkoutState === 'verification-failed' && verificationResponse ? (
                <button
                  onClick={() => void verifyPayment(verificationResponse)}
                  className="w-full ex-btn-emerald py-2.5 text-sm font-semibold"
                >
                  Retry Verification
                </button>
              ) : sdkFailed ? (
                <button
                  onClick={() => {
                    setError('');
                    setSdkFailed(false);
                    setSdkReady(false);
                    setSdkAttempt((attempt) => attempt + 1);
                  }}
                  className="w-full ex-btn-emerald py-2.5 text-sm font-semibold"
                >
                  Retry Secure Checkout Load
                </button>
              ) : (
                <button
                  onClick={openCheckout}
                  disabled={!sdkReady || sdkFailed || checkoutState === 'opening'}
                  className="w-full ex-btn-emerald py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  {checkoutState === 'opening'
                    ? 'Opening Secure Checkout...'
                    : !sdkReady
                      ? 'Loading Secure Checkout...'
                      : 'Pay Now (Test Mode)'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
