import { Router } from 'express';
import { z } from 'zod';
import { ApprovalStatus, UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { sendPaginated, sendSuccess } from '../../utils/errors';
import { processApprovalDecision } from './approval.service';

export const approvalRouter = Router();
approvalRouter.use(authenticate);

approvalRouter.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const statusParam = req.query.status ? String(req.query.status) : 'PENDING';

    const where = {
      organizationId: req.auth!.organizationId,
      ...(statusParam === 'HISTORY'
        ? { status: { not: ApprovalStatus.PENDING } }
        : { status: statusParam as ApprovalStatus }),
      ...(req.auth!.role === UserRole.DEPARTMENT_MANAGER
        ? {
            AND: [
              { OR: [{ departmentId: null }, { departmentId: { in: req.auth!.departmentIds } }] },
              { OR: [{ branchId: null }, { branchId: { in: req.auth!.branchIds } }] },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.approvalRequest.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          steps: { orderBy: { sequence: 'asc' } },
          decisions: { orderBy: { decidedAt: 'desc' } },
        },
      }),
      prisma.approvalRequest.count({ where }),
    ]);

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

approvalRouter.get('/:id', requireRoles(UserRole.DEPARTMENT_MANAGER, UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const request = await prisma.approvalRequest.findFirst({
      where: {
        id: String(req.params.id),
        organizationId: orgId,
        ...(req.auth!.role === UserRole.DEPARTMENT_MANAGER
          ? {
              AND: [
                { OR: [{ departmentId: null }, { departmentId: { in: req.auth!.departmentIds } }] },
                { OR: [{ branchId: null }, { branchId: { in: req.auth!.branchIds } }] },
              ],
            }
          : {}),
      },
      include: {
        steps: { orderBy: { sequence: 'asc' } },
        decisions: { orderBy: { decidedAt: 'asc' } },
      },
    });
    if (!request) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Approval request not found.' },
        requestId: res.locals.requestId,
      });
    }

    let transaction: unknown = null;
    let transactionCreatorUserId: string | null = null;
    switch (request.transactionType) {
      case 'MANUAL_JOURNAL':
        {
          const journal = await prisma.journalEntry.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            journalNumber: true, journalDate: true, referenceNumber: true, description: true,
            totalDebitPaise: true, totalCreditPaise: true, status: true, createdByUserId: true,
            branch: { select: { name: true } }, department: { select: { name: true } },
            lines: {
              select: {
                description: true, debitPaise: true, creditPaise: true,
                account: { select: { code: true, name: true } },
              },
            },
          },
        });
          transactionCreatorUserId = journal?.createdByUserId ?? null;
          transaction = journal ? {
            journalNumber: journal.journalNumber,
            journalDate: journal.journalDate,
            referenceNumber: journal.referenceNumber,
            description: journal.description,
            totalDebitPaise: journal.totalDebitPaise,
            totalCreditPaise: journal.totalCreditPaise,
            status: journal.status,
            branch: journal.branch,
            department: journal.department,
            lines: journal.lines,
          } : null;
        break;
        }
      case 'PURCHASE_REQUISITION':
        transaction = await prisma.purchaseRequisition.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            requisitionNumber: true, requestDate: true, requiredByDate: true, purpose: true,
            priority: true, notes: true, estimatedTotalPaise: true, status: true,
            branch: { select: { name: true } }, department: { select: { name: true } },
            lines: {
              select: {
                skuSnapshot: true, description: true, quantity: true, unitSymbolSnapshot: true,
                estimatedUnitPricePaise: true, estimatedLineTotalPaise: true,
                product: { select: { name: true } },
                variant: { select: { sku: true, variantName: true } },
              },
            },
          },
        });
        break;
      case 'PURCHASE_ORDER':
        transaction = await prisma.purchaseOrder.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            poNumber: true, orderDate: true, expectedDeliveryDate: true, paymentTerms: true,
            referenceNumber: true, notes: true, subtotalPaise: true, taxablePaise: true,
            cgstPaise: true, sgstPaise: true, igstPaise: true, totalTaxPaise: true,
            grandTotalPaise: true, status: true,
            vendor: { select: { name: true } }, warehouse: { select: { name: true } },
            branch: { select: { name: true } }, department: { select: { name: true } },
            requisition: { select: { requisitionNumber: true } },
            lines: {
              select: {
                skuSnapshot: true, description: true, orderedQuantity: true, unitSymbolSnapshot: true,
                unitPricePaise: true, taxRatePercent: true, taxablePaise: true, cgstPaise: true,
                sgstPaise: true, igstPaise: true, taxPaise: true, lineTotalPaise: true,
                product: { select: { name: true } },
                variant: { select: { sku: true, variantName: true } },
              },
            },
          },
        });
        break;
      case 'SALES_ORDER':
        transaction = await prisma.salesOrder.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            orderNumber: true, orderDate: true, expectedDeliveryDate: true, status: true,
            subtotalPaise: true, totalTaxPaise: true, grandTotalPaise: true,
            customer: { select: { name: true } }, branch: { select: { name: true } },
            department: { select: { name: true } }, warehouse: { select: { name: true } },
            lines: {
              select: {
                skuSnapshot: true, orderedQuantity: true, unitSymbol: true, unitPricePaise: true,
                taxRatePercent: true, taxPaise: true, lineTotalPaise: true,
                product: { select: { name: true } },
                variant: { select: { sku: true, variantName: true } },
              },
            },
          },
        });
        break;
      case 'VENDOR_PAYMENT':
        {
        const payment = await prisma.payment.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            paymentNumber: true, paymentDate: true, paymentMethod: true, amountPaise: true,
            referenceNumber: true, notes: true, status: true, accountId: true,
            vendor: { select: { name: true } },
            allocations: {
              select: {
                allocatedPaise: true,
                vendorInvoice: { select: { invoiceNumber: true } },
              },
            },
          },
        });
        if (payment) {
          const account = await prisma.account.findFirst({
            where: { id: payment.accountId, organizationId: orgId },
            select: { code: true, name: true },
          });
          transaction = { ...payment, account };
        }
        break;
        }
      case 'STOCK_ADJUSTMENT':
        {
        const adjustment = await prisma.stockAdjustment.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            adjustmentNumber: true, adjustmentDate: true, adjustmentType: true,
            reason: true, detailedReason: true, status: true,
            warehouse: { select: { name: true } },
            lines: {
              select: {
                productId: true, variantId: true, currentQuantity: true, adjustmentQuantity: true,
                unitCostPaise: true, lineValuePaise: true,
              },
            },
          },
        });
        if (adjustment) {
          const productIds = Array.from(new Set(adjustment.lines.map((line) => line.productId)));
          const variantIds = adjustment.lines.flatMap((line) => line.variantId ? [line.variantId] : []);
          const [products, variants] = await Promise.all([
            prisma.product.findMany({
              where: { organizationId: orgId, id: { in: productIds } },
              select: { id: true, name: true, sku: true },
            }),
            prisma.productVariant.findMany({
              where: { organizationId: orgId, id: { in: variantIds } },
              select: { id: true, sku: true, variantName: true },
            }),
          ]);
          transaction = {
            adjustmentNumber: adjustment.adjustmentNumber,
            adjustmentDate: adjustment.adjustmentDate,
            adjustmentType: adjustment.adjustmentType,
            reason: adjustment.reason,
            detailedReason: adjustment.detailedReason,
            status: adjustment.status,
            warehouse: adjustment.warehouse,
            lines: adjustment.lines.map((line) => ({
              currentQuantity: line.currentQuantity,
              adjustmentQuantity: line.adjustmentQuantity,
              unitCostPaise: line.unitCostPaise,
              lineValuePaise: line.lineValuePaise,
              product: products.find((product) => product.id === line.productId) ?? null,
              variant: variants.find((variant) => variant.id === line.variantId) ?? null,
            })),
          };
        }
        break;
        }
      case 'CREDIT_NOTE':
        transaction = await prisma.creditNote.findFirst({
          where: { id: request.entityId, organizationId: orgId },
          select: {
            creditNoteNumber: true, creditNoteType: true, creditNoteDate: true,
            reason: true, taxAdjustmentPaise: true, totalPaise: true, notes: true, status: true,
            customer: { select: { name: true } }, vendor: { select: { name: true } },
            lines: { select: { description: true, quantity: true, unitPaise: true, taxPaise: true, totalPaise: true } },
          },
        });
        break;
      case 'BUDGET_REVISION':
        transaction = await prisma.budgetRevision.findFirst({
          where: { id: request.entityId, departmentBudget: { organizationId: orgId } },
          select: {
            previousPaise: true, newPaise: true, reason: true, status: true, createdAt: true,
            departmentBudget: {
              select: {
                name: true, fiscalYear: true, allocatedPaise: true,
                branch: { select: { name: true } }, department: { select: { name: true } },
              },
            },
          },
        });
        break;
    }
    if (!transaction) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'The transaction linked to this approval could not be found.' },
        requestId: res.locals.requestId,
      });
    }

    const actorIds = Array.from(new Set([
      request.requestedByUserId,
      ...(transactionCreatorUserId ? [transactionCreatorUserId] : []),
      ...request.decisions.map((decision) => decision.decidedByUserId),
    ]));
    const actors = await prisma.user.findMany({
      where: { organizationId: orgId, id: { in: actorIds } },
      select: { id: true, fullName: true, employeeCode: true },
    });
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));
    return sendSuccess(res, {
      request: {
        id: request.id,
        requestNumber: request.requestNumber,
        transactionType: request.transactionType,
        entityReference: request.entityReference,
        amountPaise: request.amountPaise,
        priority: request.priority,
        currentSequence: request.currentSequence,
        status: request.status,
        createdAt: request.createdAt,
        requester: actorById.get(request.requestedByUserId) ?? null,
        steps: request.steps,
      },
      transaction,
      transactionCreator: transactionCreatorUserId ? actorById.get(transactionCreatorUserId) ?? null : null,
      history: request.decisions.map((decision) => ({
        sequence: decision.sequence,
        decision: decision.decision,
        remarks: decision.remarks,
        decidedAt: decision.decidedAt,
        actor: actorById.get(decision.decidedByUserId) ?? null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

approvalRouter.post(
  '/:id/approve',
  requireRoles(UserRole.DEPARTMENT_MANAGER, UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const { remarks } = z.object({ remarks: z.string().optional() }).parse(req.body || {});
      const result = await prisma.$transaction((tx) =>
        processApprovalDecision(tx, {
          organizationId: req.auth!.organizationId,
          approvalRequestId: String(req.params.id),
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          actorApprovalLimitPaise: req.auth!.approvalLimitPaise,
          actorDepartmentIds: req.auth!.departmentIds,
          actorBranchIds: req.auth!.branchIds,
          decision: 'APPROVED',
          remarks,
          requestId: res.locals.requestId as string,
        })
      );
      return sendSuccess(res, result, 'Request approved successfully.');
    } catch (err) {
      next(err);
    }
  }
);

approvalRouter.post(
  '/:id/reject',
  requireRoles(UserRole.DEPARTMENT_MANAGER, UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const { remarks } = z.object({ remarks: z.string().min(2, 'Rejection reason is required.') }).parse(req.body);
      const result = await prisma.$transaction((tx) =>
        processApprovalDecision(tx, {
          organizationId: req.auth!.organizationId,
          approvalRequestId: String(req.params.id),
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          actorApprovalLimitPaise: req.auth!.approvalLimitPaise,
          actorDepartmentIds: req.auth!.departmentIds,
          actorBranchIds: req.auth!.branchIds,
          decision: 'REJECTED',
          remarks,
          requestId: res.locals.requestId as string,
        })
      );
      return sendSuccess(res, result, 'Request rejected.');
    } catch (err) {
      next(err);
    }
  }
);

approvalRouter.post(
  '/:id/return',
  requireRoles(UserRole.DEPARTMENT_MANAGER, UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const { remarks } = z.object({ remarks: z.string().min(2, 'Reason is required.') }).parse(req.body);
      const result = await prisma.$transaction((tx) =>
        processApprovalDecision(tx, {
          organizationId: req.auth!.organizationId,
          approvalRequestId: String(req.params.id),
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          actorApprovalLimitPaise: req.auth!.approvalLimitPaise,
          actorDepartmentIds: req.auth!.departmentIds,
          actorBranchIds: req.auth!.branchIds,
          decision: 'RETURNED',
          remarks,
          requestId: res.locals.requestId as string,
        })
      );
      return sendSuccess(res, result, 'Request returned for revision.');
    } catch (err) {
      next(err);
    }
  }
);
