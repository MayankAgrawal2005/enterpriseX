'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { formatINR } from '@enterprisex/shared';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { apiFetch } from '@/lib/api';

interface PublicPayData {
  organizationName: string;
  customerName: string;
  invoiceNumber: string;
  payableAmountPaise: number;
  razorpayOrderId: string;
  status: string;
  expiresAt: string;
  testMode: boolean;
}

export default function PublicPaymentPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicPayData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (token) {
      apiFetch<PublicPayData>(`/public/pay/${token}`)
        .then(setData)
        .catch(() => setError('Payment link is invalid or unavailable.'));
    }
  }, [token]);

  return (
    <div className="min-h-screen bg-[#F7F4EB] flex items-center justify-center p-4">
      <div className="w-full max-w-md ex-card p-8 space-y-5">
        <div className="flex items-center gap-2.5">
          <EnterpriseLogo className="h-8 w-8" />
          <span className="font-bold text-[#24465F]">EnterpriseX Payment</span>
        </div>

        {error ? (
          <div className="p-3 rounded-lg bg-[#FEE2E2] text-[#991B1B] text-sm">{error}</div>
        ) : !data ? (
          <p className="text-sm text-[#64748B]">Loading payment details...</p>
        ) : (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-[#FEF3C7] text-[#92400E] text-xs font-medium">
              Razorpay Test Mode — Synthetic Assessment Checkout
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-[#64748B]">Organization</span><span className="font-medium">{data.organizationName}</span></div>
              <div className="flex justify-between"><span className="text-[#64748B]">Customer</span><span className="font-medium">{data.customerName}</span></div>
              <div className="flex justify-between"><span className="text-[#64748B]">Invoice</span><span className="font-medium">{data.invoiceNumber}</span></div>
              <div className="flex justify-between text-base font-bold pt-2 border-t border-[#E4E0D6]">
                <span>Payable Amount</span>
                <span className="text-[#24465F]">{formatINR(data.payableAmountPaise)}</span>
              </div>
              <div className="text-xs text-[#64748B]">Expires: {new Date(data.expiresAt).toLocaleDateString()}</div>
            </div>
            {data.status === 'PAID' ? (
              <div className="p-3 rounded-lg bg-[#E4F1E9] text-[#287D64] text-sm font-medium text-center">
                Payment Completed
              </div>
            ) : (
              <button
                onClick={() => alert(`Razorpay Test Order: ${data.razorpayOrderId}`)}
                className="w-full ex-btn-emerald py-2.5 text-sm font-semibold"
              >
                Pay Now (Test Mode)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
