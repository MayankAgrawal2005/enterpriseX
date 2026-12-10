'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { apiFetch } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await apiFetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setSent(true);
      toast.success('Reset instructions sent if account exists.');
    } catch {
      toast.error('Unable to process request.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F4EB] flex items-center justify-center p-4">
      <div className="w-full max-w-md ex-card p-8 space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2 justify-center">
            <EnterpriseLogo className="h-9 w-9" />
            <span className="text-lg font-bold text-[#24465F]">EnterpriseX</span>
          </Link>
          <h1 className="text-lg font-semibold">Forgot Password</h1>
        </div>
        {sent ? (
          <div className="p-4 rounded-lg bg-[#E4F1E9] text-[#287D64] text-sm">
            If an active account exists for that email, a password reset link has been sent.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
              />
            </div>
            <button disabled={loading} className="w-full ex-btn-primary py-2.5 text-sm font-semibold">
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>
        )}
        <div className="text-center">
          <Link href="/login" className="text-xs text-[#24465F] hover:underline">
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
