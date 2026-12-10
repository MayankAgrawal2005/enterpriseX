'use client';

import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch, QUERY_KEYS } from '@/lib/api';
import { toast } from 'sonner';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.notifications,
    queryFn: () => apiFetch<{ items: NotificationItem[]; unreadCount: number }>('/notifications'),
  });

  async function markAllRead() {
    await apiFetch('/notifications/read-all', { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.notifications });
    toast.success('All notifications marked as read.');
  }

  return (
    <AppShell title="Notifications">
      <div className="ex-card p-6 space-y-4 max-w-4xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Unread ({data?.unreadCount ?? 0})</h2>
          <button onClick={markAllRead} className="ex-btn-primary px-3 py-1.5 text-xs font-medium">
            Mark All as Read
          </button>
        </div>
        <div className="divide-y divide-[#E4E0D6]">
          {(data?.items ?? []).length === 0 ? (
            <p className="py-8 text-center text-sm text-[#64748B]">No notifications yet.</p>
          ) : (
            data?.items.map((n) => (
              <div key={n.id} className={`py-3 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-65' : ''}`}>
                <div>
                  <div className="text-sm font-medium">{n.title}</div>
                  <div className="text-xs text-[#64748B] mt-0.5">{n.message}</div>
                </div>
                <span className="text-[11px] text-[#64748B] shrink-0">
                  {new Date(n.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
