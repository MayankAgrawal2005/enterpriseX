import { Router } from 'express';
import { z } from 'zod';
import {
  ApprovalTransactionType,
  DiscountType,
  PaymentTerms,
  PriorityLevel,
  PurchaseOrderStatus,
  PurchaseRequisitionStatus,
  RecordStatus,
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
        const reqNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.PURCHASE_REQUISITION);
        let estimatedTotalPaise = 0;
        const lineData = [];

        for (const line of body.lines) {
          const product = await tx.product.findFirst({
            where: { id: line.productId, organizationId: orgId, status: RecordStatus.ACTIVE },
            include: { unit: true },
          });
          if (!product) {
            throw new AppError(400, ERROR_CODES.NOT_FOUND, 'Selected product is inactive or not found.');
          }
          if (!product.unit.allowsFractionalQuantity && !Number.isInteger(line.quantity)) {
            throw new AppError(422, ERROR_CODES.INVALID_QUANTITY, `Product ${product.name} requires whole number quantities.`);
          }
          const lineTotal = Math.round(line.quantity * line.estimatedUnitPricePaise);
          estimatedTotalPaise += lineTotal;
          lineData.push({
            productId: product.id,
            variantId: line.variantId || null,
            skuSnapshot: product.sku,
            description: line.description || product.name,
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
procurementRouter.get('/purchase-orders', async (req, res, next) => {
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
          lines: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

procurementRouter.get('/purchase-orders/:id', async (req, res, next) => {
  try {
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        vendor: true,
        warehouse: true,
        branch: true,
        department: true,
        lines: { include: { product: true, variant: true } },
        goodsReceipts: { orderBy: { createdAt: 'desc' } },
        vendorInvoices: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
    return sendSuccess(res, po);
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

        if (body.requisitionId) {
          const pr = await tx.purchaseRequisition.findFirst({
            where: { id: body.requisitionId, organizationId: orgId },
          });
          if (!pr) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Linked requisition not found.');
          if (pr.status === PurchaseRequisitionStatus.CONVERTED) {
            throw new AppError(409, ERROR_CODES.CONFLICT, 'This requisition has already been converted to a purchase order.');
          }
          if (pr.status !== PurchaseRequisitionStatus.APPROVED) {
            throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only approved requisitions can be converted.');
          }
          await tx.purchaseRequisition.update({
            where: { id: pr.id },
            data: { status: PurchaseRequisitionStatus.CONVERTED },
          });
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

          const product = await tx.product.findFirst({
            where: { id: l.productId, organizationId: orgId, status: RecordStatus.ACTIVE },
            include: { unit: true, taxRate: true },
          });
          if (!product) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product not found or inactive.');

          const taxPct = l.taxRatePercent ?? Number(product.taxRate.percentage);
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
            variantId: l.variantId || null,
            skuSnapshot: product.sku,
            description: l.description || product.name,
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
          include: { vendor: true },
        });
        if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
        if (existing.status !== PurchaseOrderStatus.APPROVED) {
          throw new AppError(409, ERROR_CODES.PO_NOT_APPROVED, 'This purchase order is not approved.');
        }

        const updated = await tx.purchaseOrder.update({
          where: { id: existing.id },
          data: { status: PurchaseOrderStatus.ISSUED, issuedAt: new Date() },
        });

        await createOutboxEvent(tx, {
          organizationId: req.auth!.organizationId,
          eventType: 'SEND_EMAIL',
          aggregateType: 'PurchaseOrder',
          aggregateId: updated.id,
          payload: {
            emailEventType: 'PURCHASE_ORDER_ISSUED',
            recipient: existing.vendor.email,
            templateName: 'po_issued',
            subject: `Purchase Order ${updated.poNumber} from EnterpriseX`,
            htmlContent: `<p>Dear ${existing.vendor.name},</p><p>Purchase Order <strong>${updated.poNumber}</strong> for ${formatINR(updated.grandTotalPaise)} has been issued.</p>`,
          },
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

procurementRouter.get('/purchase-orders/:id/pdf', async (req, res, next) => {
  try {
    const po = await prisma.purchaseOrder.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        organization: true,
        vendor: true,
        warehouse: true,
        lines: { include: { product: true, variant: true } },
      },
    });
    if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');

    const pdf = await generateErpPdfBuffer({
      organizationName: po.organization.name,
      title: 'PURCHASE ORDER',
      documentNumber: po.poNumber,
      dateLabel: po.orderDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Vendor', value: `${po.vendor.name} (${po.vendor.code})` },
        { label: 'Delivery Warehouse', value: `${po.warehouse.name}` },
        { label: 'Payment Terms', value: po.paymentTerms },
        { label: 'Status', value: po.status },
      ],
      columns: [
        { header: 'SKU', width: 75 },
        { header: 'Product', width: 170 },
        { header: 'Qty', width: 55, align: 'right' },
        { header: 'Unit Price', width: 75, align: 'right' },
        { header: 'Tax', width: 65, align: 'right' },
        { header: 'Line Total', width: 75, align: 'right' },
      ],
      rows: po.lines.map((l) => [
        l.skuSnapshot,
        l.description,
        `${Number(l.orderedQuantity)} ${l.unitSymbolSnapshot}`,
        formatINR(l.unitPricePaise),
        formatINR(l.taxPaise),
        formatINR(l.lineTotalPaise),
      ]),
      totals: [
        { label: 'Taxable Amount', value: formatINR(po.taxablePaise) },
        { label: 'CGST', value: formatINR(po.cgstPaise) },
        { label: 'SGST', value: formatINR(po.sgstPaise) },
        { label: 'IGST', value: formatINR(po.igstPaise) },
        { label: 'Grand Total', value: formatINR(po.grandTotalPaise), bold: true },
      ],
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${po.poNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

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
      include: { vendor: { select: { name: true } }, purchaseOrder: { select: { poNumber: true } }, lines: true },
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
        lines: z.array(z.object({ productId: z.string().uuid(), returnQuantity: z.number().positive(), unitCostPaise: z.number().int().positive() })).min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const created = await prisma.$transaction(async (tx) => {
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
            lines: {
              create: body.lines.map((l) => ({
                productId: l.productId,
                returnQuantity: l.returnQuantity,
                unitCostPaise: l.unitCostPaise,
                lineTotalPaise: Math.round(l.returnQuantity * l.unitCostPaise),
              })),
            },
          },
          include: { lines: true },
        });
      });
      return sendSuccess(res, created, 'Purchase return created.', 201);
    } catch (err) {
      next(err);
    }
  }
);
