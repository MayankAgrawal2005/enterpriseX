'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { toast } from 'sonner';
import { formatINR } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';
import { StatusPill } from '@/components/StatusPill';
import { apiFetch, ApiClientError, QUERY_KEYS } from '@/lib/api';

interface MessageItem {
  id: string;
  role: string;
  content: string;
  citationsJson?: string[];
  providerMode?: string;
}

interface AgentRunItem {
  id: string;
  workflowName: string;
  status: string;
  currentState: string;
  proposalJson?: {
    summary: string;
    totalEstimatedPaise: number;
    availableBudgetPaise: number;
    withinBudget: boolean;
    sourceReferences: string[];
    items: Array<{
      sku: string;
      productName: string;
      warehouseName: string;
      currentAvailable: number;
      reorderLevel: number;
      incomingOrdered: number;
      suggestedQuantity: number;
      suggestedVendorName: string;
      estimatedTotalPaise: number;
    }>;
  };
  resultJson?: {
    requisitionNumber: string;
    status: string;
  };
}

export default function AssistantPage() {
  const qc = useQueryClient();
  const [input, setInput] = useState('');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [runningAgent, setRunningAgent] = useState(false);

  const { data: status } = useQuery({
    queryKey: ['ai', 'status'],
    queryFn: () => apiFetch<{ enabled: boolean; provider: string; isMockMode: boolean }>('/ai/status'),
  });

  const { data: conversations = [] } = useQuery({
    queryKey: QUERY_KEYS.aiConversations,
    queryFn: () => apiFetch<Array<{ id: string; title: string; messages: MessageItem[] }>>('/ai/conversations'),
  });

  const { data: agentRuns = [] } = useQuery({
    queryKey: QUERY_KEYS.agentRuns,
    queryFn: () => apiFetch<AgentRunItem[]>('/ai/agent-runs'),
  });

  const currentConv = conversations.find((c) => c.id === activeConvId) || conversations[0];
  const latestRun = agentRuns[0];

  async function sendMessage(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || sending) return;
    setSending(true);
    setPendingQuestion(text ? msg : null);
    try {
      const res = await apiFetch<{ conversationId: string }>('/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ conversationId: currentConv?.id ?? null, message: msg }),
      });
      setActiveConvId(res.conversationId);
      setInput('');
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.aiConversations });
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'AI request failed.');
    } finally {
      setSending(false);
      setPendingQuestion(null);
    }
  }

  async function runReplenishmentAgent() {
    setRunningAgent(true);
    try {
      await apiFetch('/ai/agent-runs/replenishment', {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: `ui-replenish-${new Date().toISOString().slice(0, 16)}` }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.agentRuns });
      toast.success('Replenishment analysis completed.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Agent execution failed.');
    } finally {
      setRunningAgent(false);
    }
  }

  async function decideAgent(runId: string, decision: 'APPROVED' | 'REJECTED' | 'CANCELLED') {
    try {
      await apiFetch(`/ai/agent-runs/${runId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.agentRuns });
      await qc.invalidateQueries({ queryKey: QUERY_KEYS.requisitions });
      toast.success(decision === 'APPROVED' ? 'Draft Purchase Requisition created.' : `Proposal ${decision.toLowerCase()}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Decision failed.');
    }
  }

  async function sendFeedback(messageId: string, helpful: boolean) {
    await apiFetch(`/ai/messages/${messageId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ helpful }),
    });
    toast.success('Feedback recorded.');
  }

  return (
    <AppShell title="AI Assistant">
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Chat Panel */}
        <div className="lg:col-span-2 ex-card p-5 flex flex-col h-[620px]">
          <div className="flex items-center justify-between pb-3 border-b border-[#E4E0D6]">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-[#287D64]" />
              <span className="font-semibold text-sm">EnterpriseX Contextual Assistant</span>
            </div>
            <StatusPill status={status?.isMockMode ? 'MOCK_AI_MODE' : status?.enabled ? 'ACTIVE' : 'DISABLED'} />
          </div>

          <div className="flex flex-wrap gap-2 py-2.5 border-b border-[#E4E0D6]">
            {[
              'Which products are below reorder level?',
              'Which purchase orders are awaiting delivery?',
              'Which approvals require my attention?',
              'Which customer invoices are overdue?',
            ].map((q) => (
              <button
                key={q}
                onClick={() => sendMessage(q)}
                disabled={sending}
                aria-busy={pendingQuestion === q}
                className="text-xs px-2.5 py-1 rounded-full bg-[#F7F4EB] border border-[#E4E0D6] hover:bg-[#EFEADF] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pendingQuestion === q ? 'Loading answer...' : q}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto py-4 space-y-3">
            {(currentConv?.messages ?? []).length === 0 ? (
              <p className="text-sm text-[#64748B] text-center py-12">
                Ask a question about your authorized ERP operations, or run the Procurement Replenishment Agent.
              </p>
            ) : (
              currentConv?.messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl text-sm max-w-[85%] whitespace-pre-line ${
                    m.role === 'USER'
                      ? 'bg-[#24465F] text-white ml-auto'
                      : 'bg-[#F7F4EB] border border-[#E4E0D6] text-[#202C36]'
                  }`}
                >
                  <div>{m.content}</div>
                  {m.role === 'ASSISTANT' && (
                    <div className="flex items-center justify-between mt-2 pt-2 border-t border-[#E4E0D6]/70 text-[11px] text-[#64748B]">
                      <span>
                        {m.citationsJson && m.citationsJson.length > 0
                          ? `Sources: ${m.citationsJson.join(', ')}`
                          : 'Authorized ERP Scope'}
                      </span>
                      <div className="flex gap-2">
                        <button onClick={() => sendFeedback(m.id, true)} aria-label="Helpful"><ThumbsUp className="h-3.5 w-3.5 hover:text-[#287D64]" /></button>
                        <button onClick={() => sendFeedback(m.id, false)} aria-label="Not Helpful"><ThumbsDown className="h-3.5 w-3.5 hover:text-[#991B1B]" /></button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
            {sending && (
              <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-[#64748B]">
                <span className="inline-flex gap-1" aria-hidden="true">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#287D64] animate-pulse" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#287D64] animate-pulse [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#287D64] animate-pulse [animation-delay:300ms]" />
                </span>
                EnterpriseX is preparing a response...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="pt-3 border-t border-[#E4E0D6] flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              aria-label="Message EnterpriseX Assistant"
              placeholder="Ask EnterpriseX Assistant..."
              className="flex-1 px-3 py-2 rounded-lg border border-[#E4E0D6] text-sm"
            />
            <button disabled={sending || !input.trim()} type="submit" className="ex-btn-primary px-4 py-2 text-sm font-medium inline-flex items-center gap-1.5">
              <Send className="h-4 w-4" /> {sending ? 'Sending...' : 'Send'}
            </button>
          </form>
        </div>

        {/* Agentic Workflow Panel */}
        <div className="ex-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[#C5A46D]" />
            <h3 className="font-semibold text-sm">Procurement Replenishment Agent</h3>
          </div>
          <p className="text-xs text-[#64748B]">
            Analyzes low-stock items, pending purchase orders, and department budget to propose a draft purchase requisition requiring your explicit approval.
          </p>
          <button
            disabled={runningAgent}
            onClick={runReplenishmentAgent}
            className="w-full ex-btn-emerald py-2.5 text-xs font-semibold"
          >
            {runningAgent ? 'Analyzing Stock & Budget...' : 'Analyze Low Stock & Prepare Purchase Requisition'}
          </button>

          {latestRun && (
            <div className="p-3.5 rounded-xl bg-[#F7F4EB] border border-[#E4E0D6] space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-semibold">Latest Run</span>
                <StatusPill status={latestRun.status} />
              </div>
              {latestRun.proposalJson && (
                <>
                  <p>{latestRun.proposalJson.summary}</p>
                  {latestRun.proposalJson.items.map((item) => (
                    <div key={item.sku} className="p-2 rounded bg-white border border-[#E4E0D6] space-y-0.5">
                      <div className="font-semibold">{item.sku} — {item.productName}</div>
                      <div className="text-[#64748B]">
                        Avail: {item.currentAvailable} | Reorder: {item.reorderLevel} | Incoming: {item.incomingOrdered}
                      </div>
                      <div>
                        Suggested: <strong>{item.suggestedQuantity}</strong> via {item.suggestedVendorName} ({formatINR(item.estimatedTotalPaise)})
                      </div>
                    </div>
                  ))}
                </>
              )}
              {latestRun.status === 'WAITING_FOR_APPROVAL' && (
                <div className="flex gap-2 pt-1">
                  <button onClick={() => decideAgent(latestRun.id, 'APPROVED')} className="flex-1 ex-btn-primary py-1.5 font-semibold">
                    Approve Draft Creation
                  </button>
                  <button onClick={() => decideAgent(latestRun.id, 'REJECTED')} className="px-3 py-1.5 rounded border border-[#E4E0D6] text-[#991B1B]">
                    Reject
                  </button>
                </div>
              )}
              {latestRun.resultJson && (
                <div className="p-2 rounded bg-[#E4F1E9] text-[#287D64] font-medium">
                  Created Draft: {latestRun.resultJson.requisitionNumber} ({latestRun.resultJson.status})
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
