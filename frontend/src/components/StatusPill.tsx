import React from 'react';

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  APPROVED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  POSTED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  PAID: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  MATCHED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  RECEIVED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  DELIVERED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  CONFIRMED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  IN_STOCK: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  OPEN: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  COMPLETED: 'bg-[#E4F1E9] text-[#287D64] border-[#b7dcc8]',
  PENDING: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  PENDING_APPROVAL: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  PENDING_MATCH: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  PARTIALLY_RECEIVED: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  PARTIALLY_PAID: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  LOW_STOCK: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  WAITING_FOR_APPROVAL: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  ISSUED: 'bg-[#E0ECF4] text-[#24465F] border-[#BDD3E2]',
  DISPATCHED: 'bg-[#E0ECF4] text-[#24465F] border-[#BDD3E2]',
  IN_TRANSIT: 'bg-[#E0ECF4] text-[#24465F] border-[#BDD3E2]',
  DRAFT: 'bg-[#EFEADF] text-[#64748B] border-[#E4E0D6]',
  REJECTED: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  CANCELLED: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  INACTIVE: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  ARCHIVED: 'bg-[#EFEADF] text-[#64748B] border-[#E4E0D6]',
  OUT_OF_STOCK: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  MATCH_EXCEPTION: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
  FAILED: 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]',
};

export function StatusPill({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] || 'bg-[#EFEADF] text-[#202C36] border-[#E4E0D6]';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}
