'use client';

import React, { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { apiFetch, ApiClientError } from '@/lib/api';

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirm) {
      toast.error('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      toast.success('Password reset successfully.');
      router.push('/login');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Reset failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-xs font-medium mb-1">New Password</label>
        <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
      </div>
      <div>
        <label className="block text-xs font-medium mb-1">Confirm Password</label>
        <input type="password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm" />
      </div>
      <button disabled={loading} className="w-full ex-btn-primary py-2.5 text-sm font-semibold">
        {loading ? 'Resetting...' : 'Reset Password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen bg-[#F7F4EB] flex items-center justify-center p-4">
      <div className="w-full max-w-md ex-card p-8 space-y-4">
        <h1 className="text-lg font-semibold text-center">Reset Password</h1>
        <Suspense fallback={<p className="text-xs text-center">Loading...</p>}>
          <ResetForm />
        </Suspense>
      </div>
    </div>
  );
}
