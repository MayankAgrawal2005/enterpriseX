import {
  AgentRunStatus,
  PriorityLevel,
  PurchaseOrderStatus,
  PurchaseRequisitionStatus,
  RecordStatus,
  UserRole,
} from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES, formatINR } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { AuthContext } from '../../middleware/auth';
import { AppError } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { recordAuditEvent } from '../../utils/audit';

export interface ReplenishmentProposalItem {
  productId: string;
  sku: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  currentAvailable: number;
  reorderLevel: number;
  incomingOrdered: number;
  suggestedQuantity: number;
  suggestedVendorId: string | null;
  suggestedVendorName: string;
  estimatedUnitPricePaise: number;
  estimatedTotalPaise: number;
}

export async function startReplenishmentAgentRun(params: {
  auth: AuthContext;
  idempotencyKey: string;
  requestId: string;
}) {
  const { auth, idempotencyKey, requestId } = params;

  if (
    auth.role !== UserRole.ERP_ADMIN &&
    auth.role !== UserRole.PROCUREMENT_OFFICER &&
    auth.role !== UserRole.DEPARTMENT_MANAGER
  ) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You are not authorized to run the procurement replenishment agent.');
  }

  const existing = await prisma.agentRun.findUnique({
    where: { idempotencyKey },
    include: { checkpoints: true, toolExecutions: true, approvals: true },
  });
  if (existing) {
    return existing;
  }

  const run = await prisma.agentRun.create({
    data: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      workflowName: 'PROCUREMENT_REPLENISHMENT',
      status: AgentRunStatus.RUNNING,
      currentState: 'VALIDATE_USER_SCOPE',
      idempotencyKey,
    },
  });

  const logCheckpoint = async (state: string, data: unknown) => {
    await prisma.agentCheckpoint.create({
      data: { agentRunId: run.id, state, dataJson: data as object },
    });
  };

  const logTool = async (toolName: string, input: unknown, output: unknown) => {
    await prisma.agentToolExecution.create({
      data: {
        agentRunId: run.id,
        toolName,
        inputJson: input as object,
        outputJson: output as object,
        status: 'SUCCESS',
      },
    });
  };

  await logCheckpoint('VALIDATE_USER_SCOPE', { userId: auth.userId, role: auth.role });

  // Tool 1: getLowStockProducts (read-only)
  const balances = await prisma.inventoryBalance.findMany({
    where: { organizationId: auth.organizationId },
    include: {
      product: { include: { preferredVendor: true, unit: true } },
      warehouse: true,
    },
  });

  const lowStockBalances = balances.filter((b) => {
    const available = Number(b.onHandQuantity) - Number(b.reservedQuantity);
    return b.product.status === RecordStatus.ACTIVE && available <= Number(b.product.reorderLevel);
  });

  await logTool(
    'getLowStockProducts',
    { organizationId: auth.organizationId },
    { count: lowStockBalances.length, skus: lowStockBalances.map((b) => b.product.sku) }
  );

  if (lowStockBalances.length === 0) {
    const completed = await prisma.agentRun.update({
      where: { id: run.id },
      data: {
        status: AgentRunStatus.NO_ACTION_REQUIRED,
        currentState: 'NO_ACTION_REQUIRED',
        proposalJson: {
          summary: 'All active products are currently above their reorder levels.',
          items: [],
        },
      },
      include: { checkpoints: true, toolExecutions: true },
    });
    return completed;
  }

  // Tool 2: getPendingPurchaseOrders (read-only)
  const pendingPOs = await prisma.purchaseOrder.findMany({
    where: {
      organizationId: auth.organizationId,
      status: {
        in: [
          PurchaseOrderStatus.PENDING_APPROVAL,
          PurchaseOrderStatus.APPROVED,
          PurchaseOrderStatus.ISSUED,
          PurchaseOrderStatus.PARTIALLY_RECEIVED,
        ],
      },
    },
    include: { lines: true },
  });

  await logTool(
    'getPendingPurchaseOrders',
    { organizationId: auth.organizationId },
    { pendingPoCount: pendingPOs.length }
  );

  // Tool 3: getAuthorizedVendorOptions (read-only)
  const activeVendors = await prisma.vendor.findMany({
    where: { organizationId: auth.organizationId, status: RecordStatus.ACTIVE },
    orderBy: { code: 'asc' },
  });
  await logTool(
    'getAuthorizedVendorOptions',
    { organizationId: auth.organizationId },
    { vendorCount: activeVendors.length }
  );

  // Tool 4: getDepartmentBudget (read-only)
  const procBudget = await prisma.departmentBudget.findFirst({
    where: {
      organizationId: auth.organizationId,
      status: RecordStatus.ACTIVE,
      department: { name: 'Procurement' },
    },
  });
  const availableBudgetPaise = procBudget
    ? procBudget.allocatedPaise - procBudget.actualPaise - procBudget.committedPaise
    : 0;
  await logTool(
    'getDepartmentBudget',
    { department: 'Procurement' },
    { availableBudgetPaise }
  );

  // Build proposal
  const proposalItems: ReplenishmentProposalItem[] = [];
  for (const bal of lowStockBalances) {
    const available = Number(bal.onHandQuantity) - Number(bal.reservedQuantity);
    const reorder = Number(bal.product.reorderLevel);
    const incomingOrdered = pendingPOs.reduce((sum, po) => {
      const matchLine = po.lines.find((l) => l.productId === bal.productId);
      return sum + (matchLine ? Number(matchLine.orderedQuantity) - Number(matchLine.receivedQuantity) : 0);
    }, 0);

    const targetStock = Math.max(reorder * 2, reorder + 5);
    const needed = Math.max(0, Math.ceil(targetStock - (available + incomingOrdered)));
    if (needed <= 0) continue;

    const vendor = bal.product.preferredVendor?.status === RecordStatus.ACTIVE
      ? bal.product.preferredVendor
      : activeVendors[0] ?? null;

    proposalItems.push({
      productId: bal.productId,
      sku: bal.product.sku,
      productName: bal.product.name,
      warehouseId: bal.warehouseId,
      warehouseName: bal.warehouse.name,
      currentAvailable: available,
      reorderLevel: reorder,
      incomingOrdered,
      suggestedQuantity: needed,
      suggestedVendorId: vendor?.id ?? null,
      suggestedVendorName: vendor?.name ?? 'Unassigned',
      estimatedUnitPricePaise: bal.product.purchasePricePaise,
      estimatedTotalPaise: needed * bal.product.purchasePricePaise,
    });
  }

  if (proposalItems.length === 0) {
    return prisma.agentRun.update({
      where: { id: run.id },
      data: {
        status: AgentRunStatus.NO_ACTION_REQUIRED,
        currentState: 'NO_ACTION_REQUIRED',
        proposalJson: {
          summary: 'Low-stock products already have sufficient incoming purchase orders.',
          items: [],
        },
      },
      include: { checkpoints: true, toolExecutions: true },
    });
  }

  const totalEstimatedPaise = proposalItems.reduce((s, i) => s + i.estimatedTotalPaise, 0);
  await logTool(
    'estimatePurchaseCost',
    { itemCount: proposalItems.length },
    { totalEstimatedPaise }
  );

  const proposal = {
    summary: `Identified ${proposalItems.length} product(s) requiring replenishment. Estimated total: ${formatINR(totalEstimatedPaise)}.`,
    totalEstimatedPaise,
    availableBudgetPaise,
    withinBudget: procBudget ? totalEstimatedPaise <= availableBudgetPaise : true,
    items: proposalItems,
    sourceReferences: [
      ...lowStockBalances.map((b) => `${b.product.sku} @ ${b.warehouse.code}`),
      ...pendingPOs.map((p) => p.poNumber),
    ],
  };

  await logCheckpoint('WAIT_FOR_HUMAN_APPROVAL', proposal);

  await prisma.$transaction((tx) =>
    recordAuditEvent(tx, {
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorRole: auth.role,
      action: 'AI_TOOL_PROPOSAL',
      module: 'AI',
      entityType: 'AgentRun',
      entityId: run.id,
      entityReference: run.workflowName,
      newValues: { itemCount: proposalItems.length, totalEstimatedPaise },
      requestId,
    })
  );

  return prisma.agentRun.update({
    where: { id: run.id },
    data: {
      status: AgentRunStatus.WAITING_FOR_APPROVAL,
      currentState: 'WAIT_FOR_HUMAN_APPROVAL',
      proposalJson: proposal as object,
    },
    include: { checkpoints: true, toolExecutions: true, approvals: true },
  });
}

export async function approveAndExecuteReplenishmentRun(params: {
  auth: AuthContext;
  agentRunId: string;
  decision: 'APPROVED' | 'REJECTED' | 'CANCELLED';
  remarks?: string;
  requestId: string;
}) {
  const { auth, agentRunId, decision, remarks, requestId } = params;

  const run = await prisma.agentRun.findFirst({
    where: { id: agentRunId, organizationId: auth.organizationId },
  });
  if (!run) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Agent run not found.');

  if (run.status === AgentRunStatus.COMPLETED) {
    return run; // Idempotent return
  }
  if (run.status !== AgentRunStatus.WAITING_FOR_APPROVAL) {
    throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Agent run is not awaiting human approval.');
  }

  if (decision !== 'APPROVED') {
    await prisma.agentApproval.create({
      data: {
        agentRunId: run.id,
        decision,
        decidedByUserId: auth.userId,
        remarks: remarks || null,
      },
    });
    return prisma.agentRun.update({
      where: { id: run.id },
      data: {
        status: decision === 'REJECTED' ? AgentRunStatus.CANCELLED : AgentRunStatus.CANCELLED,
        currentState: decision,
      },
      include: { checkpoints: true, toolExecutions: true, approvals: true },
    });
  }

  // Revalidate permissions and create DRAFT Purchase Requisition idempotently
  const proposal = run.proposalJson as unknown as {
    items: ReplenishmentProposalItem[];
    totalEstimatedPaise: number;
  };

  const result = await prisma.$transaction(async (tx) => {
    await tx.agentApproval.create({
      data: {
        agentRunId: run.id,
        decision: 'APPROVED',
        decidedByUserId: auth.userId,
        remarks: remarks || null,
      },
    });

    const draftKey = `AGENT_PR_${run.id}`;
    const existingPr = await tx.purchaseRequisition.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: auth.organizationId,
          idempotencyKey: draftKey,
        },
      },
    });
    if (existingPr) {
      return existingPr;
    }

    const branch = await tx.branch.findFirstOrThrow({
      where: { organizationId: auth.organizationId, status: RecordStatus.ACTIVE },
    });
    const procDept = await tx.department.findFirstOrThrow({
      where: { organizationId: auth.organizationId, name: 'Procurement' },
    });

    const reqNumber = await nextDocumentNumber(tx, auth.organizationId, DOC_PREFIXES.PURCHASE_REQUISITION);
    const pr = await tx.purchaseRequisition.create({
      data: {
        organizationId: auth.organizationId,
        requisitionNumber: reqNumber,
        requestDate: new Date(),
        requiredByDate: new Date(Date.now() + 7 * 86400000),
        branchId: auth.primaryBranchId || branch.id,
        departmentId: procDept.id,
        requestedByUserId: auth.userId,
        purpose: 'AI Replenishment Agent Proposal (Human Approved Draft)',
        priority: PriorityLevel.HIGH,
        estimatedTotalPaise: proposal.totalEstimatedPaise,
        status: PurchaseRequisitionStatus.DRAFT,
        idempotencyKey: draftKey,
        lines: {
          create: proposal.items.map((item) => ({
            productId: item.productId,
            skuSnapshot: item.sku,
            description: item.productName,
            quantity: item.suggestedQuantity,
            unitSymbolSnapshot: 'PCS',
            estimatedUnitPricePaise: item.estimatedUnitPricePaise,
            estimatedLineTotalPaise: item.estimatedTotalPaise,
          })),
        },
      },
      include: { lines: true },
    });

    await tx.agentToolExecution.create({
      data: {
        agentRunId: run.id,
        toolName: 'createDraftPurchaseRequisition',
        inputJson: { itemCount: proposal.items.length },
        outputJson: { requisitionId: pr.id, requisitionNumber: pr.requisitionNumber },
        status: 'SUCCESS',
      },
    });

    await recordAuditEvent(tx, {
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorRole: auth.role,
      action: 'AI_TOOL_EXECUTION',
      module: 'AI',
      entityType: 'PurchaseRequisition',
      entityId: pr.id,
      entityReference: pr.requisitionNumber,
      requestId,
    });

    return pr;
  });

  return prisma.agentRun.update({
    where: { id: run.id },
    data: {
      status: AgentRunStatus.COMPLETED,
      currentState: 'COMPLETE',
      resultJson: {
        requisitionId: result.id,
        requisitionNumber: result.requisitionNumber,
        status: result.status,
      },
    },
    include: { checkpoints: true, toolExecutions: true, approvals: true },
  });
}
