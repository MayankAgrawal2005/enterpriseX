'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { apiFetch, ApiClientError } from '@/lib/api';

function ActivateForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [info, setInfo] = useState<{ fullName: string; email: string; companyName?: string | null } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoadError('Activation token is missing.');
      return;
    }
    apiFetch<{ fullName: string; email: string; companyName?: string | null }>(
      `/auth/activate-account?token=${encodeURIComponent(token)}`
    )
      .then(setInfo)
      .catch((err) => {
        const msg = err instanceof ApiClientError ? err.message : 'Invalid or expired invitation link.';
        setLoadError(msg);
        toast.error(msg);
      });
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirm) {
      toast.error('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/auth/activate-account', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      toast.success('Account activated! Please sign in.');
      router.push('/login');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Activation failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {loadError && (
        <div className="p-3 rounded-lg bg-[#FEE2E2] border border-[#FECACA] text-[#991B1B] text-xs font-medium">
          {loadError}
        </div>
      )}
      {info?.companyName && (
        <div>
          <label className="block text-xs font-medium mb-1">Company Name</label>
          <input
            type="text"
            readOnly
            value={info.companyName}
            className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm font-medium text-[#24465F]"
          />
        </div>
      )}
      <div>
        <label className="block text-xs font-medium mb-1">Full Name</label>
        <input
          type="text"
          readOnly
          value={info?.fullName || ''}
          className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-medium mb-1">Email Address</label>
        <input
          type="email"
          readOnly
          value={info?.email || ''}
          className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-[#EFEADF] text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-medium mb-1">New Password</label>
        <input
          type="password"
          required
          minLength={8}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-medium mb-1">Confirm Password</label>
        <input
          type="password"
          required
          minLength={8}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm"
        />
      </div>
      <button disabled={loading || !info} className="w-full ex-btn-primary py-2.5 text-sm font-semibold disabled:opacity-60">
        {loading ? 'Activating...' : 'Activate Account'}
      </button>
      <div className="text-center pt-1">
        <Link href="/login" className="text-xs text-[#24465F] font-medium hover:underline">
          Back to Sign In
        </Link>
      </div>
    </form>
  );
}

export default function ActivateAccountPage() {
  return (
    <div className="min-h-screen bg-[#F7F4EB] flex items-center justify-center p-4">
      <div className="w-full max-w-md ex-card p-8 space-y-4">
        <div className="flex flex-col items-center gap-2">
          <EnterpriseLogo className="h-9 w-9" />
          <h1 className="font-display text-2xl font-bold text-[#202C36] text-center">Activate Account</h1>
        </div>
        <Suspense fallback={<p className="text-xs text-center">Loading...</p>}>
          <ActivateForm />
        </Suspense>
      </div>
    </div>
  );
}
