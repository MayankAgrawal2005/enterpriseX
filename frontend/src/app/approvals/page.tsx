'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR, PaginatedResult } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface ApprovalItem {
  id: string;
  requestNumber: string;
  transactionType: string;
  entityReference: string;
  amountPaise: number;
  priority: string;
  currentSequence: number;
  status: string;
  createdAt: string;
}

interface ApprovalDetails {
  request: ApprovalItem & {
    requester: { fullName: string; employeeCode: string } | null;
    steps: Array<{ sequence: number; approverRole: string; status: string }>;
  };
  transaction: Record<string, unknown>;
  transactionCreator: { fullName: string; employeeCode: string } | null;
  history: Array<{
    sequence: number;
    decision: string;
    remarks: string | null;
    decidedAt: string;
    actor: { fullName: string; employeeCode: string } | null;
  }>;
}

const FIELD_LABELS: Record<string, string> = {
  journalNumber: 'Journal Number',
  journalDate: 'Transaction Date',
  requestNumber: 'Request Number',
  requisitionNumber: 'Requisition Number',
  poNumber: 'Purchase Order Number',
  orderNumber: 'Sales Order Number',
  paymentNumber: 'Payment Number',
  adjustmentNumber: 'Adjustment Number',
  creditNoteNumber: 'Credit Note Number',
  requestDate: 'Requested Date',
  requiredByDate: 'Required Date',
  expectedDeliveryDate: 'Expected Delivery Date',
  grandTotalPaise: 'Grand Total',
  estimatedTotalPaise: 'Estimated Total',
  totalDebitPaise: 'Total Debit',
  totalCreditPaise: 'Total Credit',
  totalTaxPaise: 'Total Tax',
  taxablePaise: 'Taxable Amount',
  amountPaise: 'Amount',
  unitPricePaise: 'Unit Price',
  estimatedUnitPricePaise: 'Estimated Unit Price',
  lineTotalPaise: 'Line Total',
  estimatedLineTotalPaise: 'Estimated Line Total',
  lineValuePaise: 'Line Value',
  unitCostPaise: 'Unit Cost',
  cgstPaise: 'CGST',
  sgstPaise: 'SGST',
  igstPaise: 'IGST',
  taxPaise: 'Tax',
  previousPaise: 'Previous Budget',
  newPaise: 'Requested Budget',
  decidedAt: 'Decision Time',
};

function displayLabel(key: string) {
  return FIELD_LABELS[key] ?? key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/^./, (letter) => letter.toUpperCase());
}

function ApprovalDetailValue({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined || value === '') return null;
  if (Array.isArray(value)) {
    return (
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-[#64748B]">{displayLabel(label)}</h4>
        {value.length === 0 ? <p className="text-sm text-[#64748B]">No items.</p> : value.map((item, index) => (
          <div key={index} className="rounded-lg border border-[#E4E0D6] bg-white p-3">
            {item && typeof item === 'object'
              ? <ApprovalDetailObject value={item as Record<string, unknown>} />
              : <span className="text-sm">{String(item)}</span>}
          </div>
        ))}
      </div>
    );
  }
  if (typeof value === 'object') {
    return (
      <div className="rounded-lg border border-[#E4E0D6] bg-white p-3">
        <h4 className="mb-2 text-xs font-semibold text-[#64748B]">{displayLabel(label)}</h4>
        <ApprovalDetailObject value={value as Record<string, unknown>} />
      </div>
    );
  }
  if (label.endsWith('Paise') && typeof value === 'number') {
    return <DetailField label={displayLabel(label)} value={formatINR(value)} />;
  }
  if (typeof value === 'string' && /(date|at)$/i.test(label) && !Number.isNaN(Date.parse(value))) {
    const date = new Date(value);
    return <DetailField label={displayLabel(label)} value={date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} />;
  }
  return <DetailField label={displayLabel(label)} value={String(value)} />;
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div className="py-1">
      <dt className="text-[11px] text-[#64748B]">{label}</dt>
      <dd className="text-sm font-medium text-[#202C36] break-words">{value}</dd>
    </div>
  );
}

function ApprovalDetailObject({ value }: { value: Record<string, unknown> }) {
  return (
    <dl className="grid sm:grid-cols-2 gap-x-5 gap-y-1">
      {Object.entries(value)
        .filter(([key]) => key !== 'id' && key !== 'accountId' && key !== 'productId' && key !== 'variantId')
        .map(([key, item]) => (
          <div key={key} className={Array.isArray(item) || (item !== null && typeof item === 'object') ? 'sm:col-span-2' : ''}>
            <ApprovalDetailValue label={key} value={item} />
          </div>
        ))}
    </dl>
  );
}

export default function PendingApprovalsPage() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const [remarksError, setRemarksError] = useState('');
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | 'return' | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [...QUERY_KEYS.approvals, 'PENDING'],
    queryFn: () => apiFetch<PaginatedResult<ApprovalItem>>('/approvals?status=PENDING'),
    refetchInterval: 20_000,
  });
  const { data: detail, isLoading: isDetailLoading, isError: isDetailError, refetch: refetchDetail } = useQuery({
    queryKey: [...QUERY_KEYS.approvals, selectedId],
    queryFn: () => apiFetch<ApprovalDetails>(`/approvals/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  async function decide(action: 'approve' | 'reject' | 'return') {
    if (!selectedId) return;
    if (action !== 'approve' && remarks.trim().length < 2) {
      setRemarksError(`Enter a meaningful reason to ${action} this request.`);
      return;
    }
    setPendingAction(action);
    setRemarksError('');
    try {
      await apiFetch(`/approvals/${selectedId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ remarks: remarks.trim() || undefined }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.approvals });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.purchaseOrders });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders });
      toast.success(action === 'approve' ? 'Request approved.' : action === 'reject' ? 'Request rejected.' : 'Request returned for revision.');
      setSelectedId(null);
      setRemarks('');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Approval action failed.');
      await refetchDetail();
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <AppShell title="Pending Approvals">
      <div className="ex-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#EFEADF] text-left text-xs uppercase text-[#64748B]">
            <tr>
              <th className="p-3">Request #</th>
              <th className="p-3">Transaction Type</th>
              <th className="p-3">Reference #</th>
              <th className="p-3">Amount</th>
              <th className="p-3">Priority</th>
              <th className="p-3">Status</th>
              <th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {isLoading ? (
              <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">Loading approvals...</td></tr>
            ) : isError ? (
              <tr><td colSpan={7} className="p-6 text-center text-[#991B1B]">
                Unable to load approvals. <button onClick={() => refetch()} className="underline">Retry</button>
              </td></tr>
            ) : (data?.items ?? []).length === 0 ? (
              <tr><td colSpan={7} className="p-6 text-center text-[#64748B]">No pending approvals in your queue.</td></tr>
            ) : (
              data?.items.map((approval) => (
                <tr key={approval.id}>
                  <td className="p-3 font-medium">{approval.requestNumber}</td>
                  <td className="p-3">{approval.transactionType.replace(/_/g, ' ')}</td>
                  <td className="p-3 font-semibold">
                    <button onClick={() => { setSelectedId(approval.id); setRemarks(''); }} className="text-[#24465F] hover:underline">
                      {approval.entityReference}
                    </button>
                  </td>
                  <td className="p-3">{formatINR(approval.amountPaise)}</td>
                  <td className="p-3">{approval.priority}</td>
                  <td className="p-3"><StatusPill status={approval.status} /></td>
                  <td className="p-3">
                    <button onClick={() => { setSelectedId(approval.id); setRemarks(''); }} className="text-xs font-semibold text-[#24465F] hover:underline">
                      View Details
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="approval-detail-title" className="ex-card w-full max-w-4xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="approval-detail-title" className="text-lg font-semibold">Approval Transaction Details</h2>
                {detail?.request && <p className="text-sm text-[#64748B]">{detail.request.requestNumber} · {detail.request.entityReference}</p>}
              </div>
              <button onClick={() => setSelectedId(null)} aria-label="Close details" className="rounded p-1 hover:bg-[#EFEADF]"><X className="h-5 w-5" /></button>
            </div>
            {isDetailLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#64748B]"><Loader2 className="h-4 w-4 animate-spin" /> Loading transaction details...</div>
            ) : isDetailError || !detail ? (
              <div className="py-8 text-center text-sm text-[#991B1B]">
                Unable to load transaction details. <button onClick={() => refetchDetail()} className="underline">Retry</button>
              </div>
            ) : (
              <>
                <div className="grid sm:grid-cols-4 gap-3 rounded-lg bg-[#F7F4EB] p-3 text-sm">
                  <div><span className="block text-xs text-[#64748B]">Transaction Type</span>{detail.request.transactionType.replace(/_/g, ' ')}</div>
                  <div><span className="block text-xs text-[#64748B]">Amount</span>{formatINR(detail.request.amountPaise)}</div>
                  <div><span className="block text-xs text-[#64748B]">Priority</span>{detail.request.priority}</div>
                  <div><span className="block text-xs text-[#64748B]">Requested By</span>{detail.request.requester?.fullName ?? 'Unknown'}</div>
                </div>

                <section className="space-y-2">
                  <h3 className="font-semibold">Transaction</h3>
                  <div className="space-y-3">
                    {detail.transactionCreator && (
                      <DetailField label="Created By" value={`${detail.transactionCreator.fullName} (${detail.transactionCreator.employeeCode})`} />
                    )}
                    <ApprovalDetailObject value={detail.transaction} />
                  </div>
                </section>

                <section className="space-y-2">
                  <h3 className="font-semibold">Approval History</h3>
                  {detail.history.length === 0 ? (
                    <p className="text-sm text-[#64748B]">No decisions recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.history.map((item, index) => (
                        <div key={`${item.sequence}-${index}`} className="rounded-lg border border-[#E4E0D6] p-3 text-sm">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-medium">{item.actor?.fullName ?? 'Unknown approver'} · {item.decision}</span>
                            <span className="text-xs text-[#64748B]">{new Date(item.decidedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>
                          </div>
                          {item.remarks && <p className="mt-1 text-[#475569]">{item.remarks}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {detail.request.status === 'PENDING' && (
                  <section className="space-y-2 border-t border-[#E4E0D6] pt-4">
                    <label className="block text-sm font-medium" htmlFor="approval-remarks">Remarks (required for Reject or Return)</label>
                    <textarea id="approval-remarks" value={remarks} onChange={(event) => { setRemarks(event.target.value); setRemarksError(''); }} rows={3} className="w-full rounded-lg border border-[#E4E0D6] bg-white px-3 py-2 text-sm" />
                    {remarksError && <p className="text-xs text-[#991B1B]">{remarksError}</p>}
                    <div className="flex flex-wrap gap-2">
                      {(['approve', 'reject', 'return'] as const).map((action) => (
                        <button
                          key={action}
                          onClick={() => decide(action)}
                          disabled={pendingAction !== null}
                          className={`inline-flex items-center gap-1.5 rounded px-3 py-2 text-sm font-medium disabled:opacity-60 ${
                            action === 'approve' ? 'bg-[#287D64] text-white' :
                              action === 'reject' ? 'bg-[#FEE2E2] text-[#991B1B]' : 'border border-[#E4E0D6] text-[#64748B]'
                          }`}
                        >
                          {pendingAction === action && <Loader2 className="h-4 w-4 animate-spin" />}
                          {pendingAction === action
                            ? action === 'approve' ? 'Approving...' : action === 'reject' ? 'Rejecting...' : 'Returning...'
                            : action === 'approve' ? 'Approve' : action === 'reject' ? 'Reject' : 'Return'}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
