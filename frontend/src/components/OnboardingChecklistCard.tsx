'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, ArrowRight, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, QUERY_KEYS } from '@/lib/api';
import type { CurrentUser } from './AppShell';

interface ChecklistData {
  dismissed: boolean;
  completedCount: number;
  totalCount: number;
  remainingCount: number;
  tasks: Array<{
    key: string;
    label: string;
    route: string;
    completed: boolean;
    hint?: string;
  }>;
}

export function OnboardingChecklistCard() {
  const qc = useQueryClient();
  const { data: user } = useQuery({
    queryKey: QUERY_KEYS.me,
    queryFn: () => apiFetch<CurrentUser>('/auth/me'),
  });

  const isAdmin = user?.role === 'ERP_ADMIN';
  const { data: checklist } = useQuery({
    queryKey: ['onboarding-checklist'],
    queryFn: () => apiFetch<ChecklistData>('/admin/onboarding-checklist'),
    enabled: Boolean(isAdmin),
  });

  if (!isAdmin || !checklist || checklist.dismissed || checklist.remainingCount === 0) {
    return null;
  }

  const pct = Math.round((checklist.completedCount / checklist.totalCount) * 100);
  const nextTask = checklist.tasks.find((t) => !t.completed);

  async function handleDismiss() {
    await apiFetch('/admin/onboarding-checklist/dismiss', { method: 'POST' });
    toast.success('Setup checklist dismissed.');
    qc.invalidateQueries({ queryKey: ['onboarding-checklist'] });
  }

  return (
    <div className="ex-card p-5 mb-6 bg-gradient-to-r from-[#FFFFFF] to-[#EFEADF]/60 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-xl font-bold text-[#24465F]">Organization Setup Checklist</h3>
          <p className="text-xs text-[#64748B]">
            {checklist.completedCount} of {checklist.totalCount} completed ({checklist.remainingCount} remaining)
          </p>
        </div>
        <div className="flex items-center gap-2">
          {nextTask && (
            <Link href={nextTask.route} className="ex-btn-emerald px-3.5 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5">
              Continue Setup <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          <button onClick={handleDismiss} className="p-1.5 rounded-lg border border-[#E4E0D6] text-[#64748B] hover:text-[#202C36]" title="Dismiss Setup Checklist">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="w-full h-2 rounded-full bg-[#EFEADF] overflow-hidden">
        <div className="h-full bg-[#287D64] transition-all duration-300" style={{ width: `${pct}%` }} />
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        {checklist.tasks.map((t) => (
          <Link
            key={t.key}
            href={t.route}
            className={`p-2.5 rounded-lg border flex items-start gap-2 transition-colors ${
              t.completed ? 'bg-[#E4F1E9]/50 border-[#b7dcc8] text-[#287D64]' : 'bg-white border-[#E4E0D6] hover:bg-[#F7F4EB]'
            }`}
          >
            {t.completed ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <Circle className="h-4 w-4 shrink-0 mt-0.5 text-[#64748B]" />}
            <div>
              <div className="font-medium">{t.label}</div>
              {!t.completed && t.hint && <div className="text-[10px] text-[#64748B] mt-0.5">{t.hint}</div>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
