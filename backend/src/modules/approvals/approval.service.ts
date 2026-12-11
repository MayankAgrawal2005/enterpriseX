import {
  ApprovalStatus,
  ApprovalTransactionType,
  Prisma,
  PriorityLevel,
  UserRole,
} from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES } from '@enterprisex/shared';
import { nextDocumentNumber } from '../../utils/sequence';
import { createNotification, recordAuditEvent } from '../../utils/audit';
import { AppError } from '../../utils/errors';

export async function createApprovalRequestForTransaction(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    transactionType: ApprovalTransactionType;
    entityId: string;
    entityReference: string;
    requestedByUserId: string;
    branchId?: string | null;
    departmentId?: string | null;
    amountPaise: number;
    priority?: PriorityLevel;
    requestId: string;
  }
) {
  const matchingRules = await tx.approvalRule.findMany({
    where: {
      organizationId: params.organizationId,
      transactionType: params.transactionType,
      isActive: true,
      minAmountPaise: { lte: params.amountPaise },
      AND: [
        { OR: [{ maxAmountPaise: null }, { maxAmountPaise: { gte: params.amountPaise } }] },
        { OR: [{ branchId: null }, ...(params.branchId ? [{ branchId: params.branchId }] : [])] },
        { OR: [{ departmentId: null }, ...(params.departmentId ? [{ departmentId: params.departmentId }] : [])] },
      ],
    },
    include: { steps: { orderBy: { sequence: 'asc' } } },
    orderBy: [{ minAmountPaise: 'desc' }],
  });

  // Prefer most specific rule (branch + department match > single scope > org-wide)
  matchingRules.sort((a, b) => {
    const scoreA = (a.branchId ? 2 : 0) + (a.departmentId ? 1 : 0);
    const scoreB = (b.branchId ? 2 : 0) + (b.departmentId ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return b.minAmountPaise - a.minAmountPaise;
  });

  const rule = matchingRules[0];
  if (!rule || rule.steps.length === 0) {
    throw new AppError(
      422,
      ERROR_CODES.VALIDATION_ERROR,
      'No active approval rule is configured for this transaction. Please contact your ERP Administrator.'
    );
  }

  const stepsToCreate = rule.steps.map((s) => ({
    sequence: s.sequence,
    approverRole: s.approverRole,
    specificUserId: s.specificUserId,
    status: ApprovalStatus.PENDING,
  }));

  // Verify at least one eligible active approver exists for step 1 (excluding self)
  const firstStep = stepsToCreate[0];
  const candidateApprovers = await tx.user.findMany({
    where: {
      organizationId: params.organizationId,
      ...(firstStep.specificUserId ? { id: firstStep.specificUserId } : { role: firstStep.approverRole }),
      accountStatus: 'ACTIVE',
      id: { not: params.requestedByUserId },
    },
    include: {
      branchAccess: { select: { branchId: true } },
      departmentAccess: { select: { departmentId: true } },
    },
  });

  const eligibleApprovers = candidateApprovers.filter((u) => {
    if (u.approvalLimitPaise !== null && params.amountPaise > u.approvalLimitPaise) return false;
    if (params.branchId && u.branchAccess.length > 0 && !u.branchAccess.some((b) => b.branchId === params.branchId)) {
      return false;
    }
    if (
      params.departmentId &&
      u.departmentAccess.length > 0 &&
      !u.departmentAccess.some((d) => d.departmentId === params.departmentId)
    ) {
      return false;
    }
    return true;
  });

  if (eligibleApprovers.length === 0) {
    throw new AppError(
      422,
      ERROR_CODES.VALIDATION_ERROR,
      'No eligible active approver with sufficient scope and approval limit is available for this transaction. Please contact your ERP Administrator.'
    );
  }

  const requestNumber = await nextDocumentNumber(
    tx,
    params.organizationId,
    DOC_PREFIXES.APPROVAL_REQUEST
  );

  const reqRecord = await tx.approvalRequest.create({
    data: {
      organizationId: params.organizationId,
      requestNumber,
      transactionType: params.transactionType,
      entityId: params.entityId,
      entityReference: params.entityReference,
      requestedByUserId: params.requestedByUserId,
      branchId: params.branchId ?? null,
      departmentId: params.departmentId ?? null,
      amountPaise: params.amountPaise,
      priority: params.priority ?? PriorityLevel.NORMAL,
      ruleSnapshotJson: (rule ?? { fallback: true }) as Prisma.InputJsonValue,
      currentSequence: 1,
      status: ApprovalStatus.PENDING,
      steps: { create: stepsToCreate },
    },
    include: { steps: true },
  });

  // Notify eligible approvers
  for (const app of eligibleApprovers) {
    await createNotification(tx, {
      organizationId: params.organizationId,
      userId: app.id,
      title: 'Approval Required',
      message: `${params.transactionType.replace(/_/g, ' ')} ${params.entityReference} requires your approval.`,
      type: 'APPROVAL_REQUIRED',
      entityType: params.transactionType,
      entityId: params.entityId,
      actionLink: '/approvals',
    });
  }

  await recordAuditEvent(tx, {
    organizationId: params.organizationId,
    actorUserId: params.requestedByUserId,
    action: 'APPROVAL_REQUESTED',
    module: 'APPROVALS',
    entityType: params.transactionType,
    entityId: params.entityId,
    entityReference: params.entityReference,
    requestId: params.requestId,
  });

  return reqRecord;
}

export async function processApprovalDecision(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    approvalRequestId: string;
    actorUserId: string;
    actorRole: UserRole;
    actorApprovalLimitPaise: number | null;
    actorDepartmentIds: string[];
    actorBranchIds: string[];
    decision: 'APPROVED' | 'REJECTED' | 'RETURNED';
    remarks?: string;
    requestId: string;
  }
) {
  const reqRecord = await tx.approvalRequest.findFirst({
    where: { id: params.approvalRequestId, organizationId: params.organizationId },
    include: { steps: { orderBy: { sequence: 'asc' } } },
  });

  if (!reqRecord) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Approval request not found.');
  }
  if (reqRecord.status !== ApprovalStatus.PENDING) {
    throw new AppError(409, ERROR_CODES.CONFLICT, 'This approval request has already been processed.');
  }
  if (reqRecord.requestedByUserId === params.actorUserId) {
    throw new AppError(403, ERROR_CODES.SELF_APPROVAL_FORBIDDEN, 'You cannot approve your own transaction.');
  }

  if (
    params.actorRole === UserRole.DEPARTMENT_MANAGER &&
    reqRecord.departmentId &&
    !params.actorDepartmentIds.includes(reqRecord.departmentId)
  ) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You do not have approval scope for this department.');
  }
  if (
    params.actorRole === UserRole.DEPARTMENT_MANAGER &&
    reqRecord.branchId &&
    !params.actorBranchIds.includes(reqRecord.branchId)
  ) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You do not have approval scope for this branch.');
  }

  const currentStep = reqRecord.steps.find((s) => s.sequence === reqRecord.currentSequence);
  if (!currentStep || currentStep.status !== ApprovalStatus.PENDING) {
    throw new AppError(409, ERROR_CODES.CONFLICT, 'No pending approval step found.');
  }

  if (currentStep.specificUserId && currentStep.specificUserId !== params.actorUserId) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'This approval step is assigned to a specific approver.');
  }

  if (currentStep.approverRole !== params.actorRole && params.actorRole !== UserRole.ERP_ADMIN) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You are not the eligible approver for this step.');
  }

  if (
    params.decision === 'APPROVED' &&
    params.actorApprovalLimitPaise !== null &&
    reqRecord.amountPaise > params.actorApprovalLimitPaise
  ) {
    throw new AppError(
      403,
      ERROR_CODES.APPROVAL_LIMIT_EXCEEDED,
      'Your approval limit is insufficient for this transaction amount.'
    );
  }

  if ((params.decision === 'REJECTED' || params.decision === 'RETURNED') && !params.remarks?.trim()) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Remarks are required when rejecting or returning.');
  }

  // Optimistic version check
  const updatedCount = await tx.approvalRequest.updateMany({
    where: { id: reqRecord.id, version: reqRecord.version, status: ApprovalStatus.PENDING },
    data: { version: { increment: 1 } },
  });
  if (updatedCount.count === 0) {
    throw new AppError(
      409,
      ERROR_CODES.STALE_VERSION_CONFLICT,
      'This record was updated by another user. Refresh and try again.'
    );
  }

  const decisionEnum =
    params.decision === 'APPROVED'
      ? ApprovalStatus.APPROVED
      : params.decision === 'REJECTED'
      ? ApprovalStatus.REJECTED
      : ApprovalStatus.RETURNED;

  await tx.approvalStep.update({
    where: { id: currentStep.id },
    data: { status: decisionEnum },
  });

  await tx.approvalDecision.create({
    data: {
      approvalRequestId: reqRecord.id,
      sequence: currentStep.sequence,
      decidedByUserId: params.actorUserId,
      decision: decisionEnum,
      remarks: params.remarks ?? null,
    },
  });

  const nextStep = reqRecord.steps.find((s) => s.sequence === reqRecord.currentSequence + 1);
  let finalStatus: ApprovalStatus = decisionEnum;

  if (params.decision === 'APPROVED' && nextStep) {
    finalStatus = ApprovalStatus.PENDING;
    await tx.approvalRequest.update({
      where: { id: reqRecord.id },
      data: { currentSequence: nextStep.sequence },
    });
  } else {
    await tx.approvalRequest.update({
      where: { id: reqRecord.id },
      data: { status: finalStatus },
    });
  }

  // Propagate final decision to source transaction
  if (finalStatus !== ApprovalStatus.PENDING) {
    await updateSourceTransactionOnApproval(tx, reqRecord.transactionType, reqRecord.entityId, finalStatus);
  }

  await createNotification(tx, {
    organizationId: params.organizationId,
    userId: reqRecord.requestedByUserId,
    title: `Request ${finalStatus}`,
    message: `${reqRecord.transactionType.replace(/_/g, ' ')} ${reqRecord.entityReference} was ${finalStatus.toLowerCase()}.`,
    type: `APPROVAL_${finalStatus}`,
    entityType: reqRecord.transactionType,
    entityId: reqRecord.entityId,
  });

  await recordAuditEvent(tx, {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: `APPROVAL_${finalStatus}`,
    module: 'APPROVALS',
    entityType: reqRecord.transactionType,
    entityId: reqRecord.entityId,
    entityReference: reqRecord.entityReference,
    reason: params.remarks,
    requestId: params.requestId,
  });

  return { id: reqRecord.id, status: finalStatus };
}

async function updateSourceTransactionOnApproval(
  tx: Prisma.TransactionClient,
  txType: ApprovalTransactionType,
  entityId: string,
  status: ApprovalStatus
) {
  const isApproved = status === ApprovalStatus.APPROVED;
  switch (txType) {
    case ApprovalTransactionType.PURCHASE_REQUISITION:
      await tx.purchaseRequisition.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : status === ApprovalStatus.RETURNED ? 'DRAFT' : 'REJECTED' },
      });
      break;
    case ApprovalTransactionType.PURCHASE_ORDER: {
      const po = await tx.purchaseOrder.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : status === ApprovalStatus.RETURNED ? 'DRAFT' : 'REJECTED' },
      });
      if (isApproved) {
        const budget = await tx.departmentBudget.findFirst({
          where: {
            organizationId: po.organizationId,
            departmentId: po.departmentId,
            status: 'ACTIVE',
          },
        });
        if (budget) {
          await tx.departmentBudget.update({
            where: { id: budget.id },
            data: { committedPaise: { increment: po.grandTotalPaise } },
          });
          await tx.budgetCommitment.upsert({
            where: { departmentBudgetId_purchaseOrderId: { departmentBudgetId: budget.id, purchaseOrderId: po.id } },
            update: { committedPaise: po.grandTotalPaise, status: 'ACTIVE' },
            create: {
              departmentBudgetId: budget.id,
              purchaseOrderId: po.id,
              committedPaise: po.grandTotalPaise,
              status: 'ACTIVE',
            },
          });
        }
      }
      break;
    }
    case ApprovalTransactionType.SALES_ORDER:
      await tx.salesOrder.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : status === ApprovalStatus.RETURNED ? 'DRAFT' : 'REJECTED' },
      });
      break;
    case ApprovalTransactionType.VENDOR_PAYMENT:
      await tx.payment.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : status === ApprovalStatus.RETURNED ? 'DRAFT' : 'CANCELLED' },
      });
      break;
    case ApprovalTransactionType.MANUAL_JOURNAL:
      await tx.journalEntry.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : status === ApprovalStatus.RETURNED ? 'DRAFT' : 'REJECTED' },
      });
      break;
    case ApprovalTransactionType.STOCK_ADJUSTMENT:
      await tx.stockAdjustment.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : status === ApprovalStatus.RETURNED ? 'DRAFT' : 'REJECTED' },
      });
      break;
    case ApprovalTransactionType.CREDIT_NOTE:
      await tx.creditNote.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : 'DRAFT' },
      });
      break;
    case ApprovalTransactionType.BUDGET_REVISION:
      await tx.budgetRevision.update({
        where: { id: entityId },
        data: { status: isApproved ? 'APPROVED' : 'REJECTED' },
      });
      break;
  }
}
