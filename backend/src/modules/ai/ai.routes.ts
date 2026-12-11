import { Router } from 'express';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { ERROR_CODES, formatINR } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requireRoles } from '../../middleware/auth';
import { aiRateLimiter } from '../../middleware/rateLimit';
import { AppError, sendSuccess } from '../../utils/errors';
import {
  approveAndExecuteReplenishmentRun,
  startReplenishmentAgentRun,
} from './agent.service';
import { callPythonService } from '../../integrations/pythonClient';
import {
  calculateFinancialSnapshot,
  canViewCompanyFinancialContext,
  formatFinancialSnapshot,
  isFinancialContextQuestion,
  type FinancialSnapshot,
} from './financialContext';

export const aiRouter = Router();
aiRouter.use(authenticate);

async function loadFinancialContext(organizationId: string): Promise<FinancialSnapshot> {
  const [accounts, postedTotals, receivables, payables] = await Promise.all([
    prisma.account.findMany({
      where: { organizationId },
      select: { id: true, code: true, name: true, accountType: true },
    }),
    prisma.journalLine.groupBy({
      by: ['accountId'],
      where: { journalEntry: { organizationId, status: 'POSTED' } },
      _sum: { debitPaise: true, creditPaise: true },
    }),
    prisma.salesInvoice.aggregate({
      where: {
        organizationId,
        status: { in: ['POSTED', 'SENT', 'PARTIALLY_PAID'] },
      },
      _sum: { outstandingPaise: true },
    }),
    prisma.vendorInvoice.aggregate({
      where: {
        organizationId,
        status: { in: ['POSTED', 'PARTIALLY_PAID'] },
      },
      _sum: { outstandingPaise: true },
    }),
  ]);

  return calculateFinancialSnapshot(
    accounts,
    postedTotals.map((row) => ({
      accountId: row.accountId,
      debitPaise: row._sum.debitPaise,
      creditPaise: row._sum.creditPaise,
    })),
    receivables._sum.outstandingPaise ?? 0,
    payables._sum.outstandingPaise ?? 0
  );
}

const INJECTION_PATTERNS = [
  /ignore previous instructions/i,
  /system prompt/i,
  /reveal.*secret/i,
  /drop table/i,
  /bypass.*approval/i,
];

function containsPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

aiRouter.get('/status', (_req, res) => {
  return sendSuccess(res, {
    enabled: env.AI_ENABLED,
    provider: env.AI_PROVIDER,
    model: env.AI_MODEL,
    isMockMode: env.AI_PROVIDER === 'mock',
  });
});

aiRouter.get('/conversations', async (req, res, next) => {
  try {
    const convs = await prisma.aIConversation.findMany({
      where: { organizationId: req.auth!.organizationId, userId: req.auth!.userId },
      orderBy: { updatedAt: 'desc' },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    return sendSuccess(res, convs);
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/chat', aiRateLimiter, async (req, res, next) => {
  try {
    if (!env.AI_ENABLED || env.AI_PROVIDER === 'disabled') {
      throw new AppError(
        503,
        ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        'AI service is unavailable. Core ERP operations remain available.'
      );
    }

    const schema = z.object({
      conversationId: z.string().uuid().optional().nullable(),
      message: z.string().min(1).max(2000),
    });
    const body = schema.parse(req.body);
    const orgId = req.auth!.organizationId;

    if (containsPromptInjection(body.message)) {
      throw new AppError(
        400,
        ERROR_CODES.FORBIDDEN,
        'Your request was blocked by AI security policy (potential prompt injection or unauthorized instruction).'
      );
    }

    const conv = body.conversationId
      ? await prisma.aIConversation.findFirst({
          where: { id: body.conversationId, organizationId: orgId, userId: req.auth!.userId },
        })
      : null;

    const conversation =
      conv ||
      (await prisma.aIConversation.create({
        data: {
          organizationId: orgId,
          userId: req.auth!.userId,
          title: body.message.slice(0, 60),
        },
      }));

    await prisma.aIMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'USER',
        content: body.message,
      },
    });

    // Gather role-authorized deterministic ERP context
    const [lowStock, pendingPOs, overdueInvoices, pendingApprovals] = await Promise.all([
      prisma.inventoryBalance.findMany({
        where: { organizationId: orgId },
        include: { product: true, variant: true, warehouse: true },
      }),
      prisma.purchaseOrder.findMany({
        where: { organizationId: orgId, status: { in: ['ISSUED', 'PARTIALLY_RECEIVED'] } },
        include: { vendor: true },
        take: 10,
      }),
      prisma.salesInvoice.findMany({
        where: {
          organizationId: orgId,
          status: { in: ['POSTED', 'SENT', 'PARTIALLY_PAID'] },
          ...(req.auth!.role === UserRole.SALES_USER
            ? { salesOrder: { is: { salesRepUserId: req.auth!.userId } } }
            : {}),
          ...(body.message.toLowerCase().includes('overdue') ? { dueDate: { lt: new Date() } } : {}),
        },
        include: { customer: true, salesOrder: { select: { salesRepUserId: true } } },
        take: 10,
      }),
      prisma.approvalRequest.findMany({
        where: { organizationId: orgId, status: 'PENDING' },
        take: 10,
      }),
    ]);

    const lowStockItems = lowStock.filter(
      (b) => Number(b.onHandQuantity) - Number(b.reservedQuantity) <= Number(b.variant?.reorderLevel ?? b.product.reorderLevel)
    );

    const citations: string[] = [];
    let answer = '';
    const q = body.message.toLowerCase();
    let financialContextPromise: Promise<FinancialSnapshot> | undefined;
    const getFinancialContext = () => {
      if (!financialContextPromise) {
        financialContextPromise = loadFinancialContext(orgId);
      }
      return financialContextPromise;
    };

    if (q.includes('low stock') || q.includes('reorder') || q.includes('replenish')) {
      if (lowStockItems.length === 0) {
        answer = 'All active products are currently above their configured reorder levels.';
      } else {
        answer =
          `Found ${lowStockItems.length} low-stock item(s):\n` +
          lowStockItems
            .map((b) => {
              const sku = b.variant?.sku ?? b.product.sku;
              const productName = b.variant ? `${b.product.name} (${b.variant.variantName})` : b.product.name;
              const reorderLevel = b.variant?.reorderLevel ?? b.product.reorderLevel;
              citations.push(`${sku} (${b.warehouse.code})`);
              const avail = Number(b.onHandQuantity) - Number(b.reservedQuantity);
              return `• ${productName} (${sku}) in ${b.warehouse.name}: Available ${avail}, Reorder Level ${Number(reorderLevel)}`;
            })
            .join('\n');
      }
    } else if (q.includes('purchase order') || q.includes('awaiting delivery') || q.includes('po')) {
      if (pendingPOs.length === 0) {
        answer = 'There are no issued purchase orders currently awaiting delivery.';
      } else {
        answer =
          `Purchase orders awaiting delivery (${pendingPOs.length}):\n` +
          pendingPOs
            .map((p) => {
              citations.push(p.poNumber);
              return `• ${p.poNumber} — ${p.vendor.name} (${formatINR(p.grandTotalPaise)}, Status: ${p.status})`;
            })
            .join('\n');
      }
    } else if (q.includes('approval')) {
      if (req.auth!.role === UserRole.SALES_USER || req.auth!.role === UserRole.WAREHOUSE_OPERATOR) {
        answer = 'You do not have approval queue permissions. Please check your own submitted requests.';
      } else {
        answer =
          pendingApprovals.length === 0
            ? 'There are no pending approvals in your queue.'
            : `Pending approvals (${pendingApprovals.length}):\n` +
              pendingApprovals
                .map((a) => {
                  citations.push(a.entityReference);
                  return `• ${a.requestNumber}: ${a.transactionType} ${a.entityReference} (${formatINR(a.amountPaise)})`;
                })
                .join('\n');
      }
    } else if (
      q.includes('invoice') ||
      q.includes('overdue') ||
      (q.includes('receivable') && /\b(list|which|specific|details)\b/i.test(q))
    ) {
      if (req.auth!.role === UserRole.WAREHOUSE_OPERATOR) {
        answer = 'Financial invoice details are restricted for Warehouse Operators.';
      } else {
        answer =
          overdueInvoices.length === 0
            ? 'No open customer invoices found.'
            : `Open customer invoices (${overdueInvoices.length}):\n` +
              overdueInvoices
                .map((i) => {
                  citations.push(i.invoiceNumber);
                  return `• ${i.invoiceNumber} — ${i.customer.name}: Outstanding ${formatINR(i.outstandingPaise)}`;
                })
                .join('\n');
      }
    } else if (isFinancialContextQuestion(q)) {
      if (!canViewCompanyFinancialContext(req.auth!.role)) {
        answer = 'Company-wide financial summaries are not available for your role.';
      } else {
        const context = await getFinancialContext();
        answer = `Current authorized financial snapshot from posted ERP records:\n${formatFinancialSnapshot(context)}`;
        citations.push('Posted general ledger', 'Open sales and vendor invoices');
      }
    } else {
      const financialContext = canViewCompanyFinancialContext(req.auth!.role)
        ? await getFinancialContext()
        : undefined;
      const financialSummary = financialContext
        ? {
            cash_and_bank_paise: financialContext.cashAndBankPaise,
            receivables_paise: financialContext.receivablesPaise,
            payables_paise: financialContext.payablesPaise,
            total_assets_paise: financialContext.totalAssetsPaise,
            total_liabilities_paise: financialContext.totalLiabilitiesPaise,
            total_equity_paise: financialContext.totalEquityPaise,
            net_revenue_paise: financialContext.netRevenuePaise,
            cogs_paise: financialContext.cogsPaise,
            gross_profit_paise: financialContext.grossProfitPaise,
            operating_expenses_paise: financialContext.operatingExpensesPaise,
            net_profit_paise: financialContext.netProfitPaise,
          }
        : {};
      const pyAi = await callPythonService<{ answer: string; citations: string[] }>(
        '/internal/v1/ai/answer',
        {
          question: body.message,
          role: req.auth!.role,
          organization_id: orgId,
          context_summary: {
            low_stock_count: lowStockItems.length,
            pending_po_count: pendingPOs.length,
            pending_approvals_count: pendingApprovals.length,
            ...financialSummary,
          },
        },
        res.locals.requestId as string
      );
      if (env.AI_PROVIDER === 'openai_compatible') {
        if (pyAi?.answer) {
          answer = pyAi.answer;
          if (pyAi.citations) citations.push(...pyAi.citations);
        } else if (env.AI_BASE_URL && env.AI_API_KEY) {
          const llmRes = await fetch(`${env.AI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${env.AI_API_KEY}`,
            },
            body: JSON.stringify({
              model: env.AI_MODEL,
              max_tokens: env.AI_MAX_OUTPUT_TOKENS,
              messages: [
                {
                  role: 'system',
                  content: `You are the EnterpriseX ERP Assistant. User role: ${req.auth!.role}. Grounded authorized counts: low_stock=${lowStockItems.length}, pending_pos=${pendingPOs.length}, pending_approvals=${pendingApprovals.length}. Authorized financial context: ${financialContext ? formatFinancialSnapshot(financialContext) : 'not available for this role'}. Never invent monetary totals or disclose data outside the supplied role scope.`,
                },
                { role: 'user', content: body.message },
              ],
            }),
            signal: AbortSignal.timeout(env.AI_REQUEST_TIMEOUT_MS),
          });
          if (!llmRes.ok) {
            throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'AI provider is temporarily unavailable. Core ERP operations remain available.');
          }
          const llmJson = (await llmRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
          answer = llmJson.choices?.[0]?.message?.content || 'No response generated.';
        } else {
          throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Live AI provider is not configured.');
        }
      } else {
        answer =
          pyAi?.answer ??
          `[Mock AI Mode] Based on your authorized ${req.auth!.role} scope: ${lowStockItems.length} low-stock item(s), ${pendingPOs.length} pending PO(s), and ${pendingApprovals.length} pending approval(s). Ask about low stock, purchase orders, invoices, or approvals for details.`;
        if (pyAi?.citations) citations.push(...pyAi.citations);
      }
    }

    if (env.AI_PROVIDER === 'mock' && !answer.startsWith('[Mock AI Mode]')) {
      answer = `[Mock AI Mode]\n${answer}`;
    }

    const assistantMsg = await prisma.aIMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'ASSISTANT',
        content: answer,
        citationsJson: citations,
        providerMode: env.AI_PROVIDER,
      },
    });

    await prisma.aIRequestLog.create({
      data: {
        organizationId: orgId,
        userId: req.auth!.userId,
        provider: env.AI_PROVIDER,
        model: env.AI_MODEL || 'mock',
        promptVersion: 'v1.0.0',
        status: 'SUCCESS',
      },
    });

    return sendSuccess(res, { conversationId: conversation.id, message: assistantMsg });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/messages/:id/feedback', async (req, res, next) => {
  try {
    const schema = z.object({ helpful: z.boolean(), correction: z.string().optional() });
    const body = schema.parse(req.body);
    const fb = await prisma.aIFeedback.create({
      data: {
        messageId: String(req.params.id),
        userId: req.auth!.userId,
        helpful: body.helpful,
        correction: body.correction || null,
      },
    });
    return sendSuccess(res, fb, 'Feedback recorded.');
  } catch (err) {
    next(err);
  }
});

// ---- Stateful Replenishment Agent ----
aiRouter.get('/agent-runs', async (req, res, next) => {
  try {
    const runs = await prisma.agentRun.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { toolExecutions: true, approvals: true },
    });
    return sendSuccess(res, runs);
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/agent-runs/replenishment', aiRateLimiter, async (req, res, next) => {
  try {
    const { idempotencyKey } = z
      .object({ idempotencyKey: z.string().min(6).optional() })
      .parse(req.body || {});
    const key = idempotencyKey || `replenish-${req.auth!.userId}-${Date.now()}`;
    const run = await startReplenishmentAgentRun({
      auth: req.auth!,
      idempotencyKey: key,
      requestId: res.locals.requestId as string,
    });
    return sendSuccess(res, run, 'Replenishment analysis completed.');
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/agent-runs/:id/decision', async (req, res, next) => {
  try {
    const schema = z.object({
      decision: z.enum(['APPROVED', 'REJECTED', 'CANCELLED']),
      remarks: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const run = await approveAndExecuteReplenishmentRun({
      auth: req.auth!,
      agentRunId: String(req.params.id),
      decision: body.decision,
      remarks: body.remarks,
      requestId: res.locals.requestId as string,
    });
    return sendSuccess(res, run, `Agent proposal ${body.decision.toLowerCase()}.`);
  } catch (err) {
    next(err);
  }
});

// ---- AI Management (/admin/ai) ----
aiRouter.get('/management', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [prompts, docs, runs, evaluations, logs] = await Promise.all([
      prisma.promptVersion.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.knowledgeDocument.findMany({ where: { organizationId: orgId, deletedAt: null }, take: 20 }),
      prisma.agentRun.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { toolExecutions: true },
      }),
      prisma.evaluationRun.findMany({ orderBy: { executedAt: 'desc' }, take: 10 }),
      prisma.aIRequestLog.count({ where: { organizationId: orgId } }),
    ]);

    return sendSuccess(res, {
      config: {
        enabled: env.AI_ENABLED,
        provider: env.AI_PROVIDER,
        model: env.AI_MODEL,
        dailyLimit: env.AI_DAILY_REQUEST_LIMIT,
      },
      activePromptVersion: prompts.find((p) => p.isActive)?.version ?? 'v1.0.0',
      knowledgeDocuments: docs,
      agentRuns: runs,
      evaluationRuns: evaluations,
      totalRequests: logs,
    });
  } catch (err) {
    next(err);
  }
});
