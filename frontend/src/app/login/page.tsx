'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { EnterpriseLogo } from '@/components/EnterpriseLogo';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setErrorMsg('Password is required.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiFetch<{ user: { role?: string }; redirectPath?: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password, rememberMe }),
      });
      queryClient.setQueryData(QUERY_KEYS.me, data.user);
      toast.success('Signed in successfully.');
      const target =
        data.redirectPath ||
        (data.user?.role === 'PLATFORM_SUPER_ADMIN' ? '/platform/dashboard' : '/dashboard');
      router.push(target);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to sign in.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F4EB] flex items-center justify-center p-4">
      <div className="w-full max-w-md ex-card p-8 space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2.5 justify-center">
            <EnterpriseLogo className="h-10 w-10" />
            <span className="text-xl font-bold text-[#24465F]">EnterpriseX</span>
          </Link>
          <h1 className="text-lg font-semibold text-[#202C36]">Sign in to your workspace</h1>
          <p className="text-xs text-[#64748B]">Enter your authorized staff credentials</p>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-[#FEE2E2] border border-[#FECACA] text-[#991B1B] text-xs font-medium">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-xs font-medium text-[#202C36]">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@enterprisex.com"
              className="w-full px-3 py-2 rounded-lg border border-[#E4E0D6] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#24465F]"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-xs font-medium text-[#202C36]">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3 py-2 pr-10 rounded-lg border border-[#E4E0D6] bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#24465F]"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2.5 top-2.5 text-[#64748B] hover:text-[#202C36]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-2 text-[#64748B] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-[#E4E0D6]"
              />
              Remember Me
            </label>
            <Link href="/forgot-password" className="text-[#24465F] font-medium hover:underline">
              Forgot Password?
            </Link>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full ex-btn-primary py-2.5 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? 'Signing In...' : 'Sign In'}
          </button>

          <div className="pt-2 text-center border-t border-[#E4E0D6]">
            <p className="text-xs text-[#64748B]">
              New business on EnterpriseX?{' '}
              <Link href="/register-company" className="text-[#287D64] font-semibold hover:underline">
                Register Company
              </Link>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
