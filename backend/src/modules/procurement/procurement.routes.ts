import { Router } from 'express';
import { z } from 'zod';
import {
  ApprovalTransactionType,
  DiscountType,
  EmailDeliveryStatus,
  PaymentTerms,
  PriorityLevel,
  Prisma,
  PurchaseOrderStatus,
  PurchaseRequisitionStatus,
  RecordStatus,
  ReturnStatus,
  UserRole,
} from '@prisma/client';
import { calculateLineAmounts, DOC_PREFIXES, ERROR_CODES, formatINR } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { createOutboxEvent, recordAuditEvent } from '../../utils/audit';
import { createApprovalRequestForTransaction } from '../approvals/approval.service';
import { generateErpPdfBuffer } from '../../utils/pdf';
import { resolveStockableProduct } from '../../utils/stockableProduct';
import { generatePurchaseOrderPdf } from '../../utils/purchaseOrderPdf';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);
}

export const procurementRouter = Router();
procurementRouter.use(authenticate);

// ============================================================================
// PURCHASE REQUISITIONS
// ============================================================================
procurementRouter.get('/purchase-requisitions', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = String(req.query.search || '').trim();

    const where = {
      organizationId: req.auth!.organizationId,
      ...(status ? { status: status as PurchaseRequisitionStatus } : {}),
      ...(search ? { requisitionNumber: { contains: search, mode: 'insensitive' as const } } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.purchaseRequisition.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          branch: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
          lines: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      }),
      prisma.purchaseRequisition.count({ where }),
    ]);

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

procurementRouter.get('/purchase-requisitions/:id', async (req, res, next) => {
  try {
    const requisition = await prisma.purchaseRequisition.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        branch: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        lines: { include: { product: true, variant: true } },
      },
    });
    if (!requisition) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase requisition not found.');
    return sendSuccess(res, requisition);
  } catch (err) {
    next(err);
  }
});

procurementRouter.post(
  '/purchase-requisitions',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        requestDate: z.string().optional(),
        requiredByDate: z.string(),
        branchId: z.string().uuid(),
        departmentId: z.string().uuid(),
        purpose: z.string().min(2),
        priority: z.nativeEnum(PriorityLevel).default(PriorityLevel.NORMAL),
        notes: z.string().optional(),
        submitForApproval: z.boolean().optional().default(false),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              description: z.string().optional(),
              quantity: z.number().positive(),
              estimatedUnitPricePaise: z.number().int().nonnegative(),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const [branch, department] = await Promise.all([
          tx.branch.findFirst({ where: { id: body.branchId, organizationId: orgId, status: RecordStatus.ACTIVE } }),
          tx.department.findFirst({ where: { id: body.departmentId, organizationId: orgId, status: RecordStatus.ACTIVE } }),
        ]);
        if (!branch || !department) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Select an active branch and department in your organization.');
        }
        if (req.auth!.role === UserRole.PROCUREMENT_OFFICER &&
          ((req.auth!.branchIds.length > 0 && !req.auth!.branchIds.includes(branch.id)) ||
            (req.auth!.departmentIds.length > 0 && !req.auth!.departmentIds.includes(department.id)))) {
          throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You do not have access to the selected branch or department.');
        }

        const reqNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.PURCHASE_REQUISITION);
        let estimatedTotalPaise = 0;
        const lineData = [];

        for (const line of body.lines) {
          const { product, variant, skuSnapshot, description } = await resolveStockableProduct(tx, {
            organizationId: orgId,
            productId: line.productId,
            variantId: line.variantId,
          });
          if (!product.unit.allowsFractionalQuantity && !Number.isInteger(line.quantity)) {
            throw new AppError(422, ERROR_CODES.INVALID_QUANTITY, `Product ${product.name} requires whole number quantities.`);
          }
          const lineTotal = Math.round(line.quantity * line.estimatedUnitPricePaise);
          estimatedTotalPaise += lineTotal;
          lineData.push({
            productId: product.id,
            variantId: variant?.id ?? null,
            skuSnapshot,
            description: line.description || description,
            quantity: line.quantity,
            unitSymbolSnapshot: product.unit.symbol,
            estimatedUnitPricePaise: line.estimatedUnitPricePaise,
            estimatedLineTotalPaise: lineTotal,
          });
        }

        const pr = await tx.purchaseRequisition.create({
          data: {
            organizationId: orgId,
            requisitionNumber: reqNumber,
            requestDate: body.requestDate ? new Date(body.requestDate) : new Date(),
            requiredByDate: new Date(body.requiredByDate),
            branchId: body.branchId,
            departmentId: body.departmentId,
            requestedByUserId: req.auth!.userId,
            purpose: body.purpose,
            priority: body.priority,
            notes: body.notes || null,
            estimatedTotalPaise,
            status: body.submitForApproval
              ? PurchaseRequisitionStatus.PENDING_APPROVAL
              : PurchaseRequisitionStatus.DRAFT,
            lines: { create: lineData },
          },
          include: { lines: true },
        });

        if (body.submitForApproval) {
          await createApprovalRequestForTransaction(tx, {
            organizationId: orgId,
            transactionType: ApprovalTransactionType.PURCHASE_REQUISITION,
            entityId: pr.id,
            entityReference: pr.requisitionNumber,
            requestedByUserId: req.auth!.userId,
            branchId: pr.branchId,
            departmentId: pr.departmentId,
            amountPaise: pr.estimatedTotalPaise,
            priority: pr.priority,
            requestId: res.locals.requestId as string,
          });
        }

        return pr;
      });

      return sendSuccess(res, created, 'Purchase requisition created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.post(
  '/purchase-requisitions/:id/submit',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const pr = await tx.purchaseRequisition.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        });
        if (!pr) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase requisition not found.');
        if (pr.status !== PurchaseRequisitionStatus.DRAFT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft requisitions can be submitted.');
        }
        const resPr = await tx.purchaseRequisition.update({
          where: { id: pr.id },
          data: { status: PurchaseRequisitionStatus.PENDING_APPROVAL },
        });
        await createApprovalRequestForTransaction(tx, {
          organizationId: req.auth!.organizationId,
          transactionType: ApprovalTransactionType.PURCHASE_REQUISITION,
          entityId: pr.id,
          entityReference: pr.requisitionNumber,
          requestedByUserId: req.auth!.userId,
          branchId: pr.branchId,
          departmentId: pr.departmentId,
          amountPaise: pr.estimatedTotalPaise,
          priority: pr.priority,
          requestId: res.locals.requestId as string,
        });
        return resPr;
      });
      return sendSuccess(res, updated, 'Purchase requisition submitted for approval.');
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.delete(
  '/purchase-requisitions/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const pr = await prisma.purchaseRequisition.findFirst({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      });
      if (!pr) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase requisition not found.');
      if (pr.status !== PurchaseRequisitionStatus.DRAFT) {
        throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft requisitions can be deleted.');
      }
      await prisma.purchaseRequisition.delete({ where: { id: pr.id } });
      return sendSuccess(res, null, 'Draft requisition deleted.');
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// PURCHASE ORDERS
// ============================================================================
procurementRouter.get(
  '/purchase-orders',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER, UserRole.WAREHOUSE_OPERATOR, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = String(req.query.search || '').trim();

    const where = {
      organizationId: req.auth!.organizationId,
      ...(status ? { status: status as PurchaseOrderStatus } : {}),
      ...(search ? { poNumber: { contains: search, mode: 'insensitive' as const } } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          vendor: { select: { id: true, name: true, code: true } },
          warehouse: { select: { id: true, name: true, code: true } },
          requisition: { select: { id: true, requisitionNumber: true } },
          lines: { include: { product: { select: { id: true, name: true, sku: true } }, variant: { select: { id: true, sku: true, variantName: true } } } },
        },
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    const emailLogs = items.length
      ? await prisma.emailDeliveryLog.findMany({
          where: {
            organizationId: req.auth!.organizationId,
            relatedRecordId: { in: items.map((item) => item.id) },
            eventType: { in: ['PURCHASE_ORDER_EMAIL', 'PURCHASE_ORDER_ISSUED'] },
          },
          orderBy: { createdAt: 'desc' },
          select: { relatedRecordId: true, status: true },
        })
      : [];
    const latestEmailStatus = new Map<string, string>();
    for (const log of emailLogs) {
      if (log.relatedRecordId && !latestEmailStatus.has(log.relatedRecordId)) {
        latestEmailStatus.set(log.relatedRecordId, log.status);
      }
    }
    return sendPaginated(
      res,
      items.map((item) => ({
        ...item,
        emailDeliveryStatus: latestEmailStatus.get(item.id) ?? 'NOT_SENT',
      })),
      total,
      page,
      pageSize
    );
  } catch (err) {
    next(err);
  }
  }
);

procurementRouter.get(
  '/purchase-orders/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER, UserRole.WAREHOUSE_OPERATOR, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
  try {
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        vendor: {
          select: {
            id: true,
            code: true,
            name: true,
            email: true,
          },
        },
        warehouse: true,
        branch: true,
        department: true,
        lines: { include: { product: true, variant: true } },
        requisition: { select: { id: true, requisitionNumber: true } },
        goodsReceipts: { orderBy: { createdAt: 'desc' } },
        vendorInvoices: { orderBy: { createdAt: 'desc' } },
      },
      }
    );
    if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
    if (req.auth!.role === UserRole.ERP_ADMIN || req.auth!.role === UserRole.PROCUREMENT_OFFICER) {
      return sendSuccess(res, po);
    }
    return sendSuccess(res, { ...po, vendor: { ...po.vendor, email: undefined } });
  } catch (err) {
    next(err);
  }
});

procurementRouter.post(
  '/purchase-orders',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        vendorId: z.string().uuid(),
        requisitionId: z.string().uuid().optional().nullable(),
        orderDate: z.string().optional(),
        expectedDeliveryDate: z.string(),
        branchId: z.string().uuid(),
        departmentId: z.string().uuid(),
        warehouseId: z.string().uuid(),
        paymentTerms: z.nativeEnum(PaymentTerms).optional(),
        referenceNumber: z.string().optional(),
        notes: z.string().optional(),
        termsAndConditions: z.string().optional(),
        submitForApproval: z.boolean().optional().default(false),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              description: z.string().optional(),
              orderedQuantity: z.number().positive(),
              unitPricePaise: z.number().int().nonnegative(),
              discountType: z.nativeEnum(DiscountType).optional().nullable(),
              discountValue: z.number().int().nonnegative().optional().default(0),
              taxRatePercent: z.number().min(0).max(100).optional(),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const vendor = await tx.vendor.findFirst({
          where: { id: body.vendorId, organizationId: orgId },
        });
        if (!vendor) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor not found.');
        if (vendor.status !== RecordStatus.ACTIVE) {
          throw new AppError(400, ERROR_CODES.INACTIVE_VENDOR, 'This vendor is inactive.');
        }

        const warehouse = await tx.warehouse.findFirst({
          where: { id: body.warehouseId, organizationId: orgId, status: RecordStatus.ACTIVE },
        });
        if (!warehouse) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Warehouse not found.');
        const [branch, department] = await Promise.all([
          tx.branch.findFirst({ where: { id: body.branchId, organizationId: orgId, status: RecordStatus.ACTIVE } }),
          tx.department.findFirst({ where: { id: body.departmentId, organizationId: orgId, status: RecordStatus.ACTIVE } }),
        ]);
        if (!branch || !department) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Select an active branch and department in your organization.');
        }
        if (req.auth!.role === UserRole.PROCUREMENT_OFFICER &&
          ((req.auth!.branchIds.length > 0 && !req.auth!.branchIds.includes(branch.id)) ||
            (req.auth!.departmentIds.length > 0 && !req.auth!.departmentIds.includes(department.id)) ||
            (req.auth!.warehouseIds.length > 0 && !req.auth!.warehouseIds.includes(warehouse.id)))) {
          throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You do not have access to the selected branch, department, or warehouse.');
        }

        if (body.requisitionId) {
          const pr = await tx.purchaseRequisition.findFirst({
            where: { id: body.requisitionId, organizationId: orgId },
            include: { lines: true },
          });
          if (!pr) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Linked requisition not found.');
          if (pr.status === PurchaseRequisitionStatus.CONVERTED) {
            throw new AppError(409, ERROR_CODES.CONFLICT, 'This requisition has already been converted to a purchase order.');
          }
          if (pr.status !== PurchaseRequisitionStatus.APPROVED) {
            throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only approved requisitions can be converted.');
          }
          if (pr.branchId !== branch.id || pr.departmentId !== department.id) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Purchase Order branch and department must match the linked requisition.');
          }
          const requestedLines = new Map(
            pr.lines.map((line) => [`${line.productId}:${line.variantId ?? ''}`, line])
          );
          if (requestedLines.size !== body.lines.length) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Purchase Order lines must match the approved requisition.');
          }
          for (const line of body.lines) {
            const approvedLine = requestedLines.get(`${line.productId}:${line.variantId ?? ''}`);
            if (!approvedLine || Number(approvedLine.quantity) !== line.orderedQuantity) {
              throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Purchase Order quantities must match the approved requisition.');
            }
          }
          const conversion = await tx.purchaseRequisition.updateMany({
            where: {
              id: pr.id,
              organizationId: orgId,
              status: PurchaseRequisitionStatus.APPROVED,
            },
            data: { status: PurchaseRequisitionStatus.CONVERTED },
          });
          if (conversion.count !== 1) {
            throw new AppError(409, ERROR_CODES.CONFLICT, 'This requisition has already been converted to a purchase order.');
          }
        }

        const isInterState = vendor.state.trim().toLowerCase() !== warehouse.state.trim().toLowerCase();
        let subtotalPaise = 0;
        let discountPaise = 0;
        let taxablePaise = 0;
        let cgstPaise = 0;
        let sgstPaise = 0;
        let igstPaise = 0;
        let totalTaxPaise = 0;
        let grandTotalPaise = 0;

        const seenProducts = new Set<string>();
        const lineRecords = [];

        for (const l of body.lines) {
          const lineKey = `${l.productId}:${l.variantId || ''}`;
          if (seenProducts.has(lineKey)) {
            throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Duplicate product/variant rows are not permitted.');
          }
          seenProducts.add(lineKey);

          const { product, variant, skuSnapshot, description } = await resolveStockableProduct(tx, {
            organizationId: orgId,
            productId: l.productId,
            variantId: l.variantId,
          });
          if (!product.unit.allowsFractionalQuantity && !Number.isInteger(l.orderedQuantity)) {
            throw new AppError(422, ERROR_CODES.INVALID_QUANTITY, `Product ${product.name} requires whole number quantities.`);
          }

          const taxPct = Number(product.taxRate.percentage);
          const calc = calculateLineAmounts({
            quantity: l.orderedQuantity,
            unitPricePaise: l.unitPricePaise,
            discountType: l.discountType ?? null,
            discountValue: l.discountValue ?? 0,
            taxRatePercent: taxPct,
            isInterState,
          });

          subtotalPaise += calc.grossPaise;
          discountPaise += calc.discountPaise;
          taxablePaise += calc.taxablePaise;
          cgstPaise += calc.cgstPaise;
          sgstPaise += calc.sgstPaise;
          igstPaise += calc.igstPaise;
          totalTaxPaise += calc.taxPaise;
          grandTotalPaise += calc.totalPaise;

          lineRecords.push({
            productId: product.id,
            variantId: variant?.id ?? null,
            skuSnapshot,
            description: l.description || description,
            orderedQuantity: l.orderedQuantity,
            unitSymbolSnapshot: product.unit.symbol,
            unitPricePaise: l.unitPricePaise,
            discountType: l.discountType ?? null,
            discountValue: l.discountValue ?? 0,
            taxRatePercent: taxPct,
            taxablePaise: calc.taxablePaise,
            cgstPaise: calc.cgstPaise,
            sgstPaise: calc.sgstPaise,
            igstPaise: calc.igstPaise,
            taxPaise: calc.taxPaise,
            lineTotalPaise: calc.totalPaise,
          });
        }

        const poNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.PURCHASE_ORDER);
        const po = await tx.purchaseOrder.create({
          data: {
            organizationId: orgId,
            poNumber,
            vendorId: vendor.id,
            requisitionId: body.requisitionId || null,
            orderDate: body.orderDate ? new Date(body.orderDate) : new Date(),
            expectedDeliveryDate: new Date(body.expectedDeliveryDate),
            branchId: body.branchId,
            departmentId: body.departmentId,
            warehouseId: warehouse.id,
            vendorBillingAddress: `${vendor.addressLine1}, ${vendor.city}, ${vendor.state} ${vendor.pinCode}`,
            deliveryAddressSnapshot: `${warehouse.address}, ${warehouse.city}, ${warehouse.state} ${warehouse.pinCode}`,
            paymentTerms: body.paymentTerms ?? vendor.paymentTerms,
            referenceNumber: body.referenceNumber || null,
            notes: body.notes || null,
            termsAndConditions: body.termsAndConditions || null,
            subtotalPaise,
            discountPaise,
            taxablePaise,
            cgstPaise,
            sgstPaise,
            igstPaise,
            totalTaxPaise,
            grandTotalPaise,
            status: body.submitForApproval ? PurchaseOrderStatus.PENDING_APPROVAL : PurchaseOrderStatus.DRAFT,
            createdByUserId: req.auth!.userId,
            lines: { create: lineRecords },
          },
          include: { lines: true, vendor: true, warehouse: true },
        });

        if (body.submitForApproval) {
          await createApprovalRequestForTransaction(tx, {
            organizationId: orgId,
            transactionType: ApprovalTransactionType.PURCHASE_ORDER,
            entityId: po.id,
            entityReference: po.poNumber,
            requestedByUserId: req.auth!.userId,
            branchId: po.branchId,
            departmentId: po.departmentId,
            amountPaise: po.grandTotalPaise,
            requestId: res.locals.requestId as string,
          });
        }

        await recordAuditEvent(tx, {
          organizationId: orgId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PO_CREATE',
          module: 'PROCUREMENT',
          entityType: 'PurchaseOrder',
          entityId: po.id,
          entityReference: po.poNumber,
          requestId: res.locals.requestId as string,
        });

        return po;
      });

      return sendSuccess(res, created, 'Purchase order created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.post(
  '/purchase-orders/:id/submit',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const po = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
        if (existing.status !== PurchaseOrderStatus.DRAFT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft purchase orders can be submitted.');
        }
        const updated = await tx.purchaseOrder.update({
          where: { id: existing.id },
          data: { status: PurchaseOrderStatus.PENDING_APPROVAL },
        });
        await createApprovalRequestForTransaction(tx, {
          organizationId: req.auth!.organizationId,
          transactionType: ApprovalTransactionType.PURCHASE_ORDER,
          entityId: updated.id,
          entityReference: updated.poNumber,
          requestedByUserId: req.auth!.userId,
          branchId: updated.branchId,
          departmentId: updated.departmentId,
          amountPaise: updated.grandTotalPaise,
          requestId: res.locals.requestId as string,
        });
        return updated;
      });
      return sendSuccess(res, po, 'Purchase order submitted for approval.');
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.post(
  '/purchase-orders/:id/issue',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const po = await prisma.$transaction(async (tx) => {
        const existing = await tx.purchaseOrder.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
        if (existing.status !== PurchaseOrderStatus.APPROVED) {
          throw new AppError(409, ERROR_CODES.PO_NOT_APPROVED, 'This purchase order is not approved.');
        }

        const updated = await tx.purchaseOrder.update({
          where: { id: existing.id },
          data: { status: PurchaseOrderStatus.ISSUED, issuedAt: new Date() },
        });

        await recordAuditEvent(tx, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PO_ISSUED',
          module: 'PROCUREMENT',
          entityType: 'PurchaseOrder',
          entityId: updated.id,
          entityReference: updated.poNumber,
          requestId: res.locals.requestId as string,
        });

        return updated;
      });

      return sendSuccess(res, po, 'Purchase order issued successfully.');
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.post(
  '/purchase-orders/:id/email',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const body = z.object({
        idempotencyKey: z.string().uuid(),
        confirmedRecipient: z.string().email(),
        message: z.string().max(2000).optional(),
      }).parse(req.body);
      const orgId = req.auth!.organizationId;
      const requestIdempotencyKey = `${String(req.params.id)}:${body.idempotencyKey}`;
      const po = await prisma.purchaseOrder.findFirst({
        where: { id: String(req.params.id), organizationId: orgId },
        include: {
          vendor: { select: { id: true, name: true, email: true } },
          organization: { select: { name: true } },
        },
      });
      if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
      if (po.status !== PurchaseOrderStatus.ISSUED) {
        throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only issued Purchase Orders can be emailed.');
      }
      if (!po.vendor.email) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Please update the vendor email address before sending this purchase order.');
      }
      if (po.vendor.email.trim().toLowerCase() !== body.confirmedRecipient.trim().toLowerCase()) {
        throw new AppError(409, ERROR_CODES.STALE_VERSION_CONFLICT, 'The vendor email changed. Review and confirm the current recipient.');
      }

      const delivery = await prisma.$transaction(async (tx) => {
        const existing = await tx.emailDeliveryLog.findFirst({
          where: { organizationId: orgId, idempotencyKey: requestIdempotencyKey },
        });
        if (existing) return existing;

        const log = await tx.emailDeliveryLog.create({
          data: {
            organizationId: orgId,
            requestedByUserId: req.auth!.userId,
            idempotencyKey: requestIdempotencyKey,
            eventType: 'PURCHASE_ORDER_EMAIL',
            recipient: po.vendor.email!,
            templateName: 'purchase_order',
            relatedRecordId: po.id,
            provider: 'brevo',
            status: EmailDeliveryStatus.QUEUED,
          },
        });
        const message = body.message?.trim();
        const htmlContent = [
          `<p>Dear ${escapeHtml(po.vendor.name)},</p>`,
          '<p>Please find attached our approved purchase order.</p>',
          `<p><strong>Purchase Order:</strong> ${escapeHtml(po.poNumber)}<br><strong>Company:</strong> ${escapeHtml(po.organization.name)}<br><strong>Total Amount:</strong> ${escapeHtml(formatINR(po.grandTotalPaise))}</p>`,
          ...(message ? [`<p>${escapeHtml(message).replace(/\r?\n/g, '<br>')}</p>`] : []),
          `<p>Regards,<br>Procurement Department<br>${escapeHtml(po.organization.name)}</p>`,
        ].join('');
        await createOutboxEvent(tx, {
          organizationId: orgId,
          eventType: 'SEND_EMAIL',
          aggregateType: 'PurchaseOrder',
          aggregateId: po.id,
          payload: {
            emailEventType: 'PURCHASE_ORDER_EMAIL',
            deliveryLogId: log.id,
            recipient: po.vendor.email,
            templateName: 'purchase_order',
            subject: `Purchase Order ${po.poNumber} — ${po.organization.name}`,
            htmlContent,
          },
        });
        await recordAuditEvent(tx, {
          organizationId: orgId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PO_EMAIL_QUEUED',
          module: 'PROCUREMENT',
          entityType: 'PurchaseOrder',
          entityId: po.id,
          entityReference: po.poNumber,
          newValues: { deliveryLogId: log.id, status: EmailDeliveryStatus.QUEUED },
          requestId: res.locals.requestId as string,
        });
        return log;
      });
      return sendSuccess(res, {
        id: delivery.id,
        recipient: delivery.recipient,
        status: delivery.status,
        requestedAt: delivery.createdAt,
      }, 'Purchase Order email queued.');
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.get(
  '/purchase-orders/:id/email-history',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const po = await prisma.purchaseOrder.findFirst({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        select: { id: true },
      });
      if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
      const history = await prisma.emailDeliveryLog.findMany({
        where: {
          organizationId: req.auth!.organizationId,
          relatedRecordId: po.id,
          eventType: { in: ['PURCHASE_ORDER_EMAIL', 'PURCHASE_ORDER_ISSUED'] },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          recipient: true,
          status: true,
          attempts: true,
          providerMessageId: true,
          createdAt: true,
          lastAttemptAt: true,
        },
      });
      return sendSuccess(res, history);
    } catch (err) {
      next(err);
    }
  }
);

procurementRouter.get(
  '/purchase-orders/:id/pdf',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER, UserRole.WAREHOUSE_OPERATOR, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
  try {
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        organization: true,
        vendor: true,
        warehouse: true,
        requisition: { select: { requisitionNumber: true } },
        lines: { include: { product: true, variant: true } },
      },
    });
    if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');

    const pdf = await generatePurchaseOrderPdf(po);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${po.poNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
  }
);

procurementRouter.delete(
  '/purchase-orders/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const po = await prisma.purchaseOrder.findFirst({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      });
      if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
      if (po.status !== PurchaseOrderStatus.DRAFT) {
        throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft purchase orders can be deleted.');
      }
      await prisma.purchaseOrder.delete({ where: { id: po.id } });
      return sendSuccess(res, null, 'Draft purchase order deleted.');
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// PURCHASE RETURNS
// ============================================================================
procurementRouter.get('/purchase-returns', async (req, res, next) => {
  try {
    const items = await prisma.purchaseReturn.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        vendor: { select: { name: true } },
        purchaseOrder: { select: { poNumber: true } },
        lines: { include: { variant: { select: { sku: true, variantName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

procurementRouter.post(
  '/purchase-returns',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        vendorId: z.string().uuid(),
        purchaseOrderId: z.string().uuid(),
        goodsReceiptId: z.string().uuid(),
        warehouseId: z.string().uuid(),
        reason: z.string().min(2),
        notes: z.string().optional(),
        lines: z.array(z.object({
          productId: z.string().uuid(),
          variantId: z.string().uuid().optional().nullable(),
          returnQuantity: z.number().positive(),
          unitCostPaise: z.number().int().positive(),
        })).min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const created = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "GoodsReceipt"
          WHERE "id" = ${body.goodsReceiptId}::uuid AND "organizationId" = ${orgId}::uuid
          FOR UPDATE
        `;
        const receipt = await tx.goodsReceipt.findFirst({
          where: {
            id: body.goodsReceiptId,
            organizationId: orgId,
            purchaseOrderId: body.purchaseOrderId,
            vendorId: body.vendorId,
            warehouseId: body.warehouseId,
            status: 'POSTED',
          },
          include: { lines: { include: { product: { include: { unit: true } } } } },
        });
        if (!receipt) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Purchase return must reference a posted goods receipt for the selected order, vendor, and warehouse.');
        }

        const quantityBySku = (productId: string, variantId: string | null) => `${productId}:${variantId ?? ''}`;
        const acceptedBySku = new Map<string, Prisma.Decimal>();
        for (const receiptLine of receipt.lines) {
          const key = quantityBySku(receiptLine.productId, receiptLine.variantId);
          acceptedBySku.set(
            key,
            (acceptedBySku.get(key) ?? new Prisma.Decimal(0)).add(receiptLine.acceptedQuantity)
          );
        }
        const priorReturns = await tx.purchaseReturnLine.findMany({
          where: {
            purchaseReturn: {
              goodsReceiptId: receipt.id,
              status: { notIn: [ReturnStatus.REJECTED, ReturnStatus.CANCELLED] },
            },
          },
          select: { productId: true, variantId: true, returnQuantity: true },
        });
        const previouslyReturnedBySku = new Map<string, Prisma.Decimal>();
        for (const returnLine of priorReturns) {
          const key = quantityBySku(returnLine.productId, returnLine.variantId);
          previouslyReturnedBySku.set(
            key,
            (previouslyReturnedBySku.get(key) ?? new Prisma.Decimal(0)).add(returnLine.returnQuantity)
          );
        }
        const returnedInRequestBySku = new Map<string, Prisma.Decimal>();
        const lineData = body.lines.map((line) => {
          const receiptLine = receipt.lines.find((candidate) =>
            candidate.productId === line.productId && (candidate.variantId ?? null) === (line.variantId ?? null)
          );
          if (!receiptLine) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Purchase return item does not match the selected goods receipt SKU.');
          }
          const key = quantityBySku(receiptLine.productId, receiptLine.variantId);
          const returnQuantity = new Prisma.Decimal(line.returnQuantity);
          const accumulatedQuantity = (previouslyReturnedBySku.get(key) ?? new Prisma.Decimal(0))
            .add(returnedInRequestBySku.get(key) ?? new Prisma.Decimal(0))
            .add(returnQuantity);
          if (accumulatedQuantity.gt(acceptedBySku.get(key) ?? new Prisma.Decimal(0))) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Purchase return quantity exceeds the accepted goods receipt quantity.');
          }
          returnedInRequestBySku.set(
            key,
            (returnedInRequestBySku.get(key) ?? new Prisma.Decimal(0)).add(returnQuantity)
          );
          if (!receiptLine.product.unit.allowsFractionalQuantity && !Number.isInteger(line.returnQuantity)) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${receiptLine.product.unit.symbol}" does not allow fractional quantities.`);
          }
          return {
            productId: receiptLine.productId,
            variantId: receiptLine.variantId,
            returnQuantity: line.returnQuantity,
            unitCostPaise: line.unitCostPaise,
            lineTotalPaise: Math.round(line.returnQuantity * line.unitCostPaise),
          };
        });
        const returnNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.PURCHASE_RETURN);
        const totalPaise = body.lines.reduce((s, l) => s + Math.round(l.returnQuantity * l.unitCostPaise), 0);
        return tx.purchaseReturn.create({
          data: {
            organizationId: orgId,
            returnNumber,
            vendorId: body.vendorId,
            purchaseOrderId: body.purchaseOrderId,
            goodsReceiptId: body.goodsReceiptId,
            warehouseId: body.warehouseId,
            returnDate: new Date(),
            reason: body.reason,
            notes: body.notes || null,
            totalPaise,
            createdByUserId: req.auth!.userId,
            lines: { create: lineData },
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });
      return sendSuccess(res, created, 'Purchase return created.', 201);
    } catch (err) {
      next(err);
    }
  }
);
