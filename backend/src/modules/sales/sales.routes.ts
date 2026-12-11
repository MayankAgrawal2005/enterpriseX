import { Router } from 'express';
import { z } from 'zod';
import {
  ApprovalTransactionType,
  DiscountType,
  FulfillmentStatus,
  JournalStatus,
  PaymentTerms,
  Prisma,
  QuotationStatus,
  RecordStatus,
  ReturnStatus,
  SalesOrderStatus,
  ShipmentStatus,
  StockMovementType,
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
import { findInventoryBalance } from '../../utils/inventoryBalance';
import { resolveStockableProduct } from '../../utils/stockableProduct';

export const salesRouter = Router();
salesRouter.use(authenticate);

async function lockSalesOrder(
  tx: Prisma.TransactionClient,
  salesOrderId: string,
  organizationId: string
): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "SalesOrder"
    WHERE "id" = ${salesOrderId}::uuid
      AND "organizationId" = ${organizationId}::uuid
    FOR UPDATE
  `;
  if (rows.length === 0) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
  }
}

// ============================================================================
// QUOTATIONS
// ============================================================================
salesRouter.get('/quotations', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const where = { organizationId: req.auth!.organizationId };
    const [items, total] = await Promise.all([
      prisma.quotation.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, name: true, code: true } },
          lines: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              variant: { select: { sku: true, variantName: true, attributeValuesJson: true } },
            },
          },
        },
      }),
      prisma.quotation.count({ where }),
    ]);
    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

salesRouter.post(
  '/quotations',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        customerId: z.string().uuid(),
        validUntil: z.string(),
        branchId: z.string().uuid(),
        paymentTerms: z.nativeEnum(PaymentTerms).optional(),
        notes: z.string().optional(),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              quantity: z.number().positive(),
              unitPricePaise: z.number().int().nonnegative(),
              discountType: z.nativeEnum(DiscountType).optional().nullable(),
              discountValue: z.number().int().nonnegative().optional().default(0),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, organizationId: orgId },
        });
        if (!customer || customer.status !== RecordStatus.ACTIVE) {
          throw new AppError(400, ERROR_CODES.INACTIVE_CUSTOMER, 'Customer is inactive or not found.');
        }

        const branch = await tx.branch.findFirst({ where: { id: body.branchId, organizationId: orgId } });
        if (!branch) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Branch not found.');

        const isInterState = customer.billingState.trim().toLowerCase() !== branch.state.trim().toLowerCase();
        let subtotalPaise = 0;
        let discountPaise = 0;
        let taxablePaise = 0;
        let totalTaxPaise = 0;
        let grandTotalPaise = 0;
        const lineRecords = [];

        for (const l of body.lines) {
          const stockable = await resolveStockableProduct(tx, {
            organizationId: orgId,
            productId: l.productId,
            variantId: l.variantId,
          });
          const prod = stockable.product;
          if (!prod.unit.allowsFractionalQuantity && !Number.isInteger(l.quantity)) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${prod.unit.symbol}" does not allow fractional quantities.`);
          }

          const calc = calculateLineAmounts({
            quantity: l.quantity,
            unitPricePaise: l.unitPricePaise,
            discountType: l.discountType ?? null,
            discountValue: l.discountValue ?? 0,
            taxRatePercent: Number(prod.taxRate.percentage),
            isInterState,
          });
          subtotalPaise += calc.grossPaise;
          discountPaise += calc.discountPaise;
          taxablePaise += calc.taxablePaise;
          totalTaxPaise += calc.taxPaise;
          grandTotalPaise += calc.totalPaise;

          lineRecords.push({
            productId: prod.id,
            variantId: stockable.variant?.id ?? null,
            skuSnapshot: stockable.skuSnapshot,
            quantity: l.quantity,
            unitSymbol: prod.unit.symbol,
            unitPricePaise: l.unitPricePaise,
            discountType: l.discountType ?? null,
            discountValue: l.discountValue ?? 0,
            taxRatePercent: Number(prod.taxRate.percentage),
            lineTotalPaise: calc.totalPaise,
          });
        }

        const quotationNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.QUOTATION);
        return tx.quotation.create({
          data: {
            organizationId: orgId,
            quotationNumber,
            customerId: customer.id,
            quotationDate: new Date(),
            validUntil: new Date(body.validUntil),
            branchId: branch.id,
            salesRepUserId: req.auth!.userId,
            billingAddressSnapshot: `${customer.billingAddress1}, ${customer.billingCity}, ${customer.billingState}`,
            shippingAddressSnapshot: `${customer.shippingAddress1}, ${customer.shippingCity}, ${customer.shippingState}`,
            paymentTerms: body.paymentTerms ?? customer.paymentTerms,
            notes: body.notes || null,
            subtotalPaise,
            discountPaise,
            taxablePaise,
            totalTaxPaise,
            grandTotalPaise,
            status: QuotationStatus.DRAFT,
            lines: { create: lineRecords },
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, created, 'Quotation created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.get('/quotations/:id/pdf', async (req, res, next) => {
  try {
    const q = await prisma.quotation.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        organization: true,
        customer: true,
        lines: { include: { product: true, variant: { select: { sku: true, variantName: true } } } },
      },
    });
    if (!q) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Quotation not found.');

    const pdf = await generateErpPdfBuffer({
      organizationName: q.organization.name,
      title: 'SALES QUOTATION',
      documentNumber: q.quotationNumber,
      dateLabel: q.quotationDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Customer', value: q.customer.name },
        { label: 'Valid Until', value: q.validUntil.toISOString().slice(0, 10) },
        { label: 'Status', value: q.status },
      ],
      columns: [
        { header: 'SKU', width: 80 },
        { header: 'Product', width: 185 },
        { header: 'Qty', width: 60, align: 'right' },
        { header: 'Unit Price', width: 90, align: 'right' },
        { header: 'Line Total', width: 100, align: 'right' },
      ],
      rows: q.lines.map((l) => [
        l.skuSnapshot,
        l.variant ? `${l.product.name} (${l.variant.variantName})` : l.product.name,
        `${Number(l.quantity)} ${l.unitSymbol}`,
        formatINR(l.unitPricePaise),
        formatINR(l.lineTotalPaise),
      ]),
      totals: [
        { label: 'Taxable Amount', value: formatINR(q.taxablePaise) },
        { label: 'Tax', value: formatINR(q.totalTaxPaise) },
        { label: 'Grand Total', value: formatINR(q.grandTotalPaise), bold: true },
      ],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${q.quotationNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// SALES ORDERS
// ============================================================================
salesRouter.get('/orders', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const status = req.query.status ? String(req.query.status) : undefined;
    const where = {
      organizationId: req.auth!.organizationId,
      ...(status ? { status: status as SalesOrderStatus } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.salesOrder.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, name: true, code: true } },
          warehouse: { select: { id: true, name: true, code: true } },
          lines: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              variant: { select: { sku: true, variantName: true } },
            },
          },
        },
      }),
      prisma.salesOrder.count({ where }),
    ]);
    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

salesRouter.get('/orders/:id', async (req, res, next) => {
  try {
    const order = await prisma.salesOrder.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        customer: true,
        warehouse: true,
        branch: true,
        department: true,
        lines: { include: { product: true, variant: true } },
        shipments: true,
        salesInvoices: true,
      },
    });
    if (!order) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
    return sendSuccess(res, order);
  } catch (err) {
    next(err);
  }
});

salesRouter.post(
  '/orders',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        customerId: z.string().uuid(),
        quotationId: z.string().uuid().optional().nullable(),
        expectedDeliveryDate: z.string(),
        branchId: z.string().uuid(),
        departmentId: z.string().uuid(),
        warehouseId: z.string().uuid(),
        paymentTerms: z.nativeEnum(PaymentTerms).optional(),
        customerReference: z.string().optional(),
        notes: z.string().optional(),
        submitForApproval: z.boolean().optional().default(false),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              orderedQuantity: z.number().positive(),
              unitPricePaise: z.number().int().nonnegative(),
              discountType: z.nativeEnum(DiscountType).optional().nullable(),
              discountValue: z.number().int().nonnegative().optional().default(0),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, organizationId: orgId },
        });
        if (!customer || customer.status !== RecordStatus.ACTIVE) {
          throw new AppError(400, ERROR_CODES.INACTIVE_CUSTOMER, 'Customer is inactive or not found.');
        }

        const warehouse = await tx.warehouse.findFirst({
          where: { id: body.warehouseId, organizationId: orgId, status: RecordStatus.ACTIVE },
        });
        if (!warehouse) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Warehouse not found.');

        const isInterState =
          customer.billingState.trim().toLowerCase() !== warehouse.state.trim().toLowerCase();

        let subtotalPaise = 0;
        let discountPaise = 0;
        let taxablePaise = 0;
        let cgstPaise = 0;
        let sgstPaise = 0;
        let igstPaise = 0;
        let totalTaxPaise = 0;
        let grandTotalPaise = 0;
        const lineRecords = [];

        for (const l of body.lines) {
          const stockable = await resolveStockableProduct(tx, {
            organizationId: orgId,
            productId: l.productId,
            variantId: l.variantId,
          });
          const prod = stockable.product;
          if (!prod.unit.allowsFractionalQuantity && !Number.isInteger(l.orderedQuantity)) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${prod.unit.symbol}" does not allow fractional quantities.`);
          }

          const calc = calculateLineAmounts({
            quantity: l.orderedQuantity,
            unitPricePaise: l.unitPricePaise,
            discountType: l.discountType ?? null,
            discountValue: l.discountValue ?? 0,
            taxRatePercent: Number(prod.taxRate.percentage),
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
            productId: prod.id,
            variantId: stockable.variant?.id ?? null,
            skuSnapshot: stockable.skuSnapshot,
            orderedQuantity: l.orderedQuantity,
            unitSymbol: prod.unit.symbol,
            unitPricePaise: l.unitPricePaise,
            discountType: l.discountType ?? null,
            discountValue: l.discountValue ?? 0,
            taxRatePercent: Number(prod.taxRate.percentage),
            taxablePaise: calc.taxablePaise,
            cgstPaise: calc.cgstPaise,
            sgstPaise: calc.sgstPaise,
            igstPaise: calc.igstPaise,
            taxPaise: calc.taxPaise,
            lineTotalPaise: calc.totalPaise,
          });
        }

        const orderNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.SALES_ORDER);
        const so = await tx.salesOrder.create({
          data: {
            organizationId: orgId,
            orderNumber,
            customerId: customer.id,
            quotationId: body.quotationId || null,
            orderDate: new Date(),
            expectedDeliveryDate: new Date(body.expectedDeliveryDate),
            branchId: body.branchId,
            departmentId: body.departmentId,
            warehouseId: warehouse.id,
            salesRepUserId: req.auth!.userId,
            billingAddressSnapshot: `${customer.billingAddress1}, ${customer.billingCity}, ${customer.billingState}`,
            shippingAddressSnapshot: `${customer.shippingAddress1}, ${customer.shippingCity}, ${customer.shippingState}`,
            paymentTerms: body.paymentTerms ?? customer.paymentTerms,
            customerReference: body.customerReference || null,
            notes: body.notes || null,
            subtotalPaise,
            discountPaise,
            taxablePaise,
            cgstPaise,
            sgstPaise,
            igstPaise,
            totalTaxPaise,
            grandTotalPaise,
            status: body.submitForApproval
              ? SalesOrderStatus.PENDING_APPROVAL
              : SalesOrderStatus.DRAFT,
            lines: { create: lineRecords },
          },
          include: { lines: true, customer: true, warehouse: true },
        });

        if (body.submitForApproval) {
          await createApprovalRequestForTransaction(tx, {
            organizationId: orgId,
            transactionType: ApprovalTransactionType.SALES_ORDER,
            entityId: so.id,
            entityReference: so.orderNumber,
            requestedByUserId: req.auth!.userId,
            branchId: so.branchId,
            departmentId: so.departmentId,
            amountPaise: so.grandTotalPaise,
            requestId: res.locals.requestId as string,
          });
        }

        return so;
      });

      return sendSuccess(res, created, 'Sales order created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.post(
  '/orders/:id/submit',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const so = await tx.salesOrder.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        });
        if (!so) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
        if (so.status !== SalesOrderStatus.DRAFT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft sales orders can be submitted.');
        }
        const resSo = await tx.salesOrder.update({
          where: { id: so.id },
          data: { status: SalesOrderStatus.PENDING_APPROVAL },
        });
        await createApprovalRequestForTransaction(tx, {
          organizationId: req.auth!.organizationId,
          transactionType: ApprovalTransactionType.SALES_ORDER,
          entityId: so.id,
          entityReference: so.orderNumber,
          requestedByUserId: req.auth!.userId,
          branchId: so.branchId,
          departmentId: so.departmentId,
          amountPaise: so.grandTotalPaise,
          requestId: res.locals.requestId as string,
        });
        return resSo;
      });
      return sendSuccess(res, updated, 'Sales order submitted for approval.');
    } catch (err) {
      next(err);
    }
  }
);

// Confirm Sales Order with atomic stock reservation (concurrency-safe!)
salesRouter.post(
  '/orders/:id/confirm',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const confirmed = await prisma.$transaction(async (tx) => {
        const so = await tx.salesOrder.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { customer: true, lines: { include: { product: { include: { unit: true } } } } },
        });
        if (!so) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
        if (so.status !== SalesOrderStatus.APPROVED) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Sales order must be approved before confirmation.');
        }
        if (so.customer.status !== RecordStatus.ACTIVE) {
          throw new AppError(400, ERROR_CODES.INACTIVE_CUSTOMER, 'Customer is inactive.');
        }

        // Optimistic lock on SO
        const lock = await tx.salesOrder.updateMany({
          where: { id: so.id, status: SalesOrderStatus.APPROVED, version: so.version },
          data: { status: SalesOrderStatus.CONFIRMED, version: { increment: 1 } },
        });
        if (lock.count === 0) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Sales order was already confirmed or updated.');
        }

        // Atomically reserve inventory using conditional SQL update to prevent race conditions
        for (const line of so.lines) {
          const qty = Number(line.orderedQuantity);
          const updatedRows = await tx.$executeRaw`
            UPDATE "InventoryBalance"
            SET "reservedQuantity" = "reservedQuantity" + ${qty}::decimal,
                "updatedAt" = NOW()
            WHERE "organizationId" = ${so.organizationId}::uuid
              AND "productId" = ${line.productId}::uuid
              AND "warehouseId" = ${so.warehouseId}::uuid
              AND (("variantId" IS NULL AND ${line.variantId}::uuid IS NULL) OR "variantId" = ${line.variantId}::uuid)
              AND ("onHandQuantity" - "reservedQuantity") >= ${qty}::decimal
          `;

          if (updatedRows === 0) {
            const bal = await findInventoryBalance(tx, {
              organizationId: so.organizationId,
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: so.warehouseId,
            });
            const avail = bal ? Number(bal.onHandQuantity) - Number(bal.reservedQuantity) : 0;
            throw new AppError(
              409,
              ERROR_CODES.INSUFFICIENT_STOCK,
              `Insufficient stock for ${line.product.name}. Requested: ${qty} ${line.unitSymbol}. Available: ${avail} ${line.unitSymbol}.`
            );
          }

          await tx.stockReservation.create({
            data: {
              organizationId: so.organizationId,
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: so.warehouseId,
              salesOrderId: so.id,
              quantity: qty,
              status: 'ACTIVE',
            },
          });

          // Check low stock alert
          const postBal = await findInventoryBalance(tx, {
            organizationId: so.organizationId,
            productId: line.productId,
            variantId: line.variantId,
            warehouseId: so.warehouseId,
          });
          if (postBal) {
            const available = Number(postBal.onHandQuantity) - Number(postBal.reservedQuantity);
            if (available <= Number(line.product.reorderLevel)) {
              const existingAlert = await tx.inventoryAlert.findFirst({
                where: {
                  organizationId: so.organizationId,
                  productId: line.productId,
                  warehouseId: so.warehouseId,
                  status: 'ACTIVE',
                },
              });
              if (!existingAlert) {
                await tx.inventoryAlert.create({
                  data: {
                    organizationId: so.organizationId,
                    productId: line.productId,
                    warehouseId: so.warehouseId,
                    availableQty: available,
                    reorderLevel: line.product.reorderLevel,
                    status: 'ACTIVE',
                  },
                });
              }
            }
          }
        }

        // Create Fulfillment work item
        await tx.fulfillment.create({
          data: {
            organizationId: so.organizationId,
            salesOrderId: so.id,
            warehouseId: so.warehouseId,
            status: FulfillmentStatus.PENDING,
            lines: {
              create: so.lines.map((l) => ({
                salesOrderLineId: l.id,
                productId: l.productId,
                orderedQuantity: l.orderedQuantity,
              })),
            },
          },
        });

        await createOutboxEvent(tx, {
          organizationId: so.organizationId,
          eventType: 'SALES_ORDER_CONFIRMED',
          aggregateType: 'SalesOrder',
          aggregateId: so.id,
          payload: { orderNumber: so.orderNumber },
        });

        await recordAuditEvent(tx, {
          organizationId: so.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'SO_CONFIRMED',
          module: 'SALES',
          entityType: 'SalesOrder',
          entityId: so.id,
          entityReference: so.orderNumber,
          requestId: res.locals.requestId as string,
        });

        return tx.salesOrder.findUniqueOrThrow({ where: { id: so.id }, include: { lines: true } });
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, confirmed, 'Sales order confirmed and stock reserved.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.post(
  '/orders/:id/cancel',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(req.body);
      const cancelled = await prisma.$transaction(async (tx) => {
        const orderId = String(req.params.id);
        await lockSalesOrder(tx, orderId, req.auth!.organizationId);
        const order = await tx.salesOrder.findFirst({
          where: { id: orderId, organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!order) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
        if (req.auth!.role === UserRole.SALES_USER && order.salesRepUserId !== req.auth!.userId) {
          throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You can only cancel your own sales orders.');
        }
        const cancellableStatuses: SalesOrderStatus[] = [
          SalesOrderStatus.DRAFT,
          SalesOrderStatus.PENDING_APPROVAL,
          SalesOrderStatus.APPROVED,
          SalesOrderStatus.CONFIRMED,
        ];
        if (!cancellableStatuses.includes(order.status)) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only unfulfilled sales orders can be cancelled.');
        }

        const [committedShipment, invoiceCount, returnCount] = await Promise.all([
          tx.shipment.findFirst({
            where: {
              salesOrderId: order.id,
              status: { notIn: [ShipmentStatus.DRAFT, ShipmentStatus.CANCELLED] },
            },
            select: { id: true },
          }),
          tx.salesInvoice.count({ where: { organizationId: order.organizationId, salesOrderId: order.id } }),
          tx.salesReturn.count({ where: { organizationId: order.organizationId, salesOrderId: order.id } }),
        ]);
        if (
          committedShipment ||
          invoiceCount > 0 ||
          returnCount > 0 ||
          order.lines.some((line) => Number(line.dispatchedQuantity) > 0)
        ) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Sales orders with dispatch, invoice, or return history cannot be cancelled.');
        }

        const activeReservations = await tx.stockReservation.findMany({
          where: {
            organizationId: order.organizationId,
            salesOrderId: order.id,
            status: 'ACTIVE',
          },
        });
        for (const reservation of activeReservations) {
          const released = await tx.inventoryBalance.updateMany({
            where: {
              organizationId: reservation.organizationId,
              productId: reservation.productId,
              variantId: reservation.variantId,
              warehouseId: reservation.warehouseId,
              reservedQuantity: { gte: reservation.quantity },
            },
            data: { reservedQuantity: { decrement: reservation.quantity } },
          });
          if (released.count !== 1) {
            throw new AppError(409, ERROR_CODES.CONFLICT, 'The reserved inventory no longer matches this order; cancellation was not applied.');
          }
          await tx.stockReservation.update({
            where: { id: reservation.id },
            data: { status: 'RELEASED' },
          });
        }

        const draftShipments = await tx.shipment.findMany({
          where: { organizationId: order.organizationId, salesOrderId: order.id, status: ShipmentStatus.DRAFT },
          select: { id: true, shipmentNumber: true },
        });
        for (const shipment of draftShipments) {
          await tx.shipment.update({
            where: { id: shipment.id },
            data: { status: ShipmentStatus.CANCELLED, version: { increment: 1 } },
          });
          await recordAuditEvent(tx, {
            organizationId: order.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            action: 'SHIPMENT_CANCELLED',
            module: 'SALES',
            entityType: 'Shipment',
            entityId: shipment.id,
            entityReference: shipment.shipmentNumber,
            reason,
            requestId: res.locals.requestId as string,
          });
        }

        await tx.fulfillment.updateMany({
          where: { organizationId: order.organizationId, salesOrderId: order.id, status: { not: FulfillmentStatus.CANCELLED } },
          data: { status: FulfillmentStatus.CANCELLED },
        });
        await tx.approvalRequest.updateMany({
          where: {
            organizationId: order.organizationId,
            entityId: order.id,
            transactionType: ApprovalTransactionType.SALES_ORDER,
            status: 'PENDING',
          },
          data: { status: 'CANCELLED', version: { increment: 1 } },
        });
        const update = await tx.salesOrder.updateMany({
          where: { id: order.id, organizationId: order.organizationId, status: order.status, version: order.version },
          data: { status: SalesOrderStatus.CANCELLED, version: { increment: 1 } },
        });
        if (update.count !== 1) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Sales order changed before cancellation could be completed.');
        }
        await recordAuditEvent(tx, {
          organizationId: order.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'SALES_ORDER_CANCELLED',
          module: 'SALES',
          entityType: 'SalesOrder',
          entityId: order.id,
          entityReference: order.orderNumber,
          previousValues: { status: order.status },
          newValues: { status: SalesOrderStatus.CANCELLED },
          reason,
          requestId: res.locals.requestId as string,
        });
        return tx.salesOrder.findUniqueOrThrow({ where: { id: order.id } });
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, cancelled, 'Unfulfilled sales order cancelled; active reservations released.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.get('/orders/:id/pdf', async (req, res, next) => {
  try {
    const so = await prisma.salesOrder.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        organization: true,
        customer: true,
        warehouse: true,
        lines: { include: { product: true, variant: { select: { sku: true, variantName: true } } } },
      },
    });
    if (!so) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');

    const pdf = await generateErpPdfBuffer({
      organizationName: so.organization.name,
      title: 'SALES ORDER',
      documentNumber: so.orderNumber,
      dateLabel: so.orderDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Customer', value: `${so.customer.name} (${so.customer.code})` },
        { label: 'Warehouse', value: so.warehouse.name },
        { label: 'Status', value: so.status },
      ],
      columns: [
        { header: 'SKU', width: 75 },
        { header: 'Product', width: 170 },
        { header: 'Qty', width: 55, align: 'right' },
        { header: 'Unit Price', width: 75, align: 'right' },
        { header: 'Tax', width: 65, align: 'right' },
        { header: 'Line Total', width: 75, align: 'right' },
      ],
      rows: so.lines.map((l) => [
        l.skuSnapshot,
        l.variant ? `${l.product.name} (${l.variant.variantName})` : l.product.name,
        `${Number(l.orderedQuantity)} ${l.unitSymbol}`,
        formatINR(l.unitPricePaise),
        formatINR(l.taxPaise),
        formatINR(l.lineTotalPaise),
      ]),
      totals: [
        { label: 'Taxable Amount', value: formatINR(so.taxablePaise) },
        { label: 'Tax', value: formatINR(so.totalTaxPaise) },
        { label: 'Grand Total', value: formatINR(so.grandTotalPaise), bold: true },
      ],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${so.orderNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// FULFILLMENT & SHIPMENTS
// ============================================================================
salesRouter.get('/fulfillments', async (req, res, next) => {
  try {
    const items = await prisma.fulfillment.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        salesOrder: { include: { customer: { select: { id: true, name: true } } } },
        warehouse: { select: { id: true, name: true, code: true } },
        lines: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

salesRouter.post(
  '/fulfillments/:id/pick',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const schema = z.object({
        lines: z.array(z.object({ lineId: z.string().uuid(), pickedQuantity: z.number().nonnegative() })),
        pickingNotes: z.string().optional(),
      });
      const body = schema.parse(req.body);

      const updated = await prisma.$transaction(async (tx) => {
        const f = await tx.fulfillment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!f) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Fulfillment not found.');

        for (const l of body.lines) {
          const fl = f.lines.find((x) => x.id === l.lineId);
          if (!fl) continue;
          if (l.pickedQuantity > Number(fl.orderedQuantity)) {
            throw new AppError(422, ERROR_CODES.EXCEEDS_REMAINING_QUANTITY, 'Picked quantity cannot exceed ordered quantity.');
          }
          await tx.fulfillmentLine.update({
            where: { id: fl.id },
            data: { pickedQuantity: l.pickedQuantity },
          });
        }

        return tx.fulfillment.update({
          where: { id: f.id },
          data: {
            status: FulfillmentStatus.PICKED,
            pickingNotes: body.pickingNotes || null,
            pickedByUserId: req.auth!.userId,
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });
      return sendSuccess(res, updated, 'Picking completed.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.post(
  '/fulfillments/:id/pack',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const schema = z.object({
        numberOfPackages: z.number().int().positive().default(1),
        packingNotes: z.string().optional(),
        lines: z.array(z.object({ lineId: z.string().uuid(), packedQuantity: z.number().nonnegative() })),
      });
      const body = schema.parse(req.body);

      const updated = await prisma.$transaction(async (tx) => {
        const f = await tx.fulfillment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!f) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Fulfillment not found.');

        for (const l of body.lines) {
          const fl = f.lines.find((x) => x.id === l.lineId);
          if (!fl) continue;
          if (l.packedQuantity > Number(fl.pickedQuantity)) {
            throw new AppError(422, ERROR_CODES.EXCEEDS_REMAINING_QUANTITY, 'Packed quantity cannot exceed picked quantity.');
          }
          await tx.fulfillmentLine.update({
            where: { id: fl.id },
            data: { packedQuantity: l.packedQuantity },
          });
        }

        return tx.fulfillment.update({
          where: { id: f.id },
          data: {
            status: FulfillmentStatus.PACKED,
            numberOfPackages: body.numberOfPackages,
            packingNotes: body.packingNotes || null,
            packedByUserId: req.auth!.userId,
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });
      return sendSuccess(res, updated, 'Items packed and ready for shipment.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.get('/shipments', async (req, res, next) => {
  try {
    const items = await prisma.shipment.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        salesOrder: { include: { customer: { select: { id: true, name: true } } } },
        warehouse: { select: { id: true, name: true } },
        lines: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

salesRouter.post(
  '/shipments',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const schema = z.object({
        salesOrderId: z.string().uuid(),
        fulfillmentId: z.string().uuid().optional().nullable(),
        carrierName: z.string().min(2),
        trackingNumber: z.string().optional(),
        vehicleNumber: z.string().optional(),
        numberOfPackages: z.number().int().positive().default(1),
        deliveryNotes: z.string().optional(),
        lines: z.array(z.object({ salesOrderLineId: z.string().uuid(), dispatchQuantity: z.number().positive() })).min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        await lockSalesOrder(tx, body.salesOrderId, orgId);
        const so = await tx.salesOrder.findFirst({
          where: { id: body.salesOrderId, organizationId: orgId },
          include: { lines: true },
        });
        if (!so) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
        const shippableStatuses: SalesOrderStatus[] = [
          SalesOrderStatus.CONFIRMED,
          SalesOrderStatus.PARTIALLY_DISPATCHED,
        ];
        if (!shippableStatuses.includes(so.status)) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only confirmed sales orders can be shipped.');
        }

        if (new Set(body.lines.map((line) => line.salesOrderLineId)).size !== body.lines.length) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Each sales order line may appear only once per shipment.');
        }

        const activeDraft = await tx.shipment.findFirst({
          where: {
            organizationId: orgId,
            salesOrderId: so.id,
            fulfillmentId: body.fulfillmentId || null,
            status: ShipmentStatus.DRAFT,
          },
          select: { shipmentNumber: true },
        });
        if (activeDraft) {
          throw new AppError(409, ERROR_CODES.CONFLICT, `A draft shipment (${activeDraft.shipmentNumber}) already exists for this fulfillment.`);
        }

        if (body.fulfillmentId) {
          const fulfillment = await tx.fulfillment.findFirst({
            where: {
              id: body.fulfillmentId,
              organizationId: orgId,
              salesOrderId: so.id,
              status: FulfillmentStatus.PACKED,
            },
            include: { lines: true },
          });
          if (!fulfillment) {
            throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Shipment requires a packed fulfillment for this sales order.');
          }
          for (const line of body.lines) {
            const fulfillmentLine = fulfillment.lines.find((candidate) => candidate.salesOrderLineId === line.salesOrderLineId);
            if (!fulfillmentLine || line.dispatchQuantity > Number(fulfillmentLine.packedQuantity)) {
              throw new AppError(422, ERROR_CODES.EXCEEDS_REMAINING_QUANTITY, 'Shipment quantity cannot exceed the packed fulfillment quantity.');
            }
          }
        }

        const draftLines = await tx.shipmentLine.findMany({
          where: { shipment: { organizationId: orgId, salesOrderId: so.id, status: ShipmentStatus.DRAFT } },
          select: { salesOrderLineId: true, dispatchQuantity: true },
        });
        const draftBySalesOrderLine = new Map<string, number>();
        for (const line of draftLines) {
          draftBySalesOrderLine.set(
            line.salesOrderLineId,
            (draftBySalesOrderLine.get(line.salesOrderLineId) ?? 0) + Number(line.dispatchQuantity)
          );
        }

        const shipmentNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.SHIPMENT);
        const lineData = body.lines.map((l) => {
          const sol = so.lines.find((x) => x.id === l.salesOrderLineId);
          if (!sol) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order line not found.');
          const remaining =
            Number(sol.orderedQuantity) -
            Number(sol.dispatchedQuantity) -
            (draftBySalesOrderLine.get(sol.id) ?? 0);
          if (l.dispatchQuantity > remaining) {
            throw new AppError(
              422,
              ERROR_CODES.EXCEEDS_REMAINING_QUANTITY,
              `Shipment quantity exceeds the remaining quantity for ${sol.skuSnapshot}.`
            );
          }
          return {
            salesOrderLineId: sol.id,
            productId: sol.productId,
            dispatchQuantity: l.dispatchQuantity,
          };
        });

        return tx.shipment.create({
          data: {
            organizationId: orgId,
            shipmentNumber,
            salesOrderId: so.id,
            fulfillmentId: body.fulfillmentId || null,
            warehouseId: so.warehouseId,
            shipmentDate: new Date(),
            shippingAddress: so.shippingAddressSnapshot,
            carrierName: body.carrierName,
            trackingNumber: body.trackingNumber || null,
            vehicleNumber: body.vehicleNumber || null,
            numberOfPackages: body.numberOfPackages,
            deliveryNotes: body.deliveryNotes || null,
            status: ShipmentStatus.DRAFT,
            lines: { create: lineData },
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, created, 'Shipment draft created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.post(
  '/shipments/:id/cancel',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(req.body);
      const cancelled = await prisma.$transaction(async (tx) => {
        const shipmentId = String(req.params.id);
        const initial = await tx.shipment.findFirst({
          where: { id: shipmentId, organizationId: req.auth!.organizationId },
          select: { salesOrderId: true },
        });
        if (!initial) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shipment not found.');
        await lockSalesOrder(tx, initial.salesOrderId, req.auth!.organizationId);
        const shipment = await tx.shipment.findFirst({
          where: { id: shipmentId, organizationId: req.auth!.organizationId },
        });
        if (!shipment) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shipment not found.');
        if (shipment.status !== ShipmentStatus.DRAFT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only an undispatched draft shipment can be cancelled.');
        }

        const updated = await tx.shipment.updateMany({
          where: {
            id: shipment.id,
            organizationId: shipment.organizationId,
            status: ShipmentStatus.DRAFT,
            version: shipment.version,
          },
          data: { status: ShipmentStatus.CANCELLED, version: { increment: 1 } },
        });
        if (updated.count !== 1) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Shipment changed before cancellation could be completed.');
        }
        await recordAuditEvent(tx, {
          organizationId: shipment.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'SHIPMENT_CANCELLED',
          module: 'SALES',
          entityType: 'Shipment',
          entityId: shipment.id,
          entityReference: shipment.shipmentNumber,
          previousValues: { status: shipment.status },
          newValues: { status: ShipmentStatus.CANCELLED },
          reason,
          requestId: res.locals.requestId as string,
        });
        return tx.shipment.findUniqueOrThrow({ where: { id: shipment.id }, include: { lines: true } });
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, cancelled, 'Draft shipment cancelled.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.post(
  '/shipments/:id/dispatch',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const dispatched = await prisma.$transaction(async (tx) => {
        const initial = await tx.shipment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          select: { salesOrderId: true },
        });
        if (!initial) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shipment not found.');
        await lockSalesOrder(tx, initial.salesOrderId, req.auth!.organizationId);
        const shipment = await tx.shipment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: { include: { salesOrderLine: true } }, salesOrder: true },
        });
        if (!shipment) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shipment not found.');
        if (shipment.status !== ShipmentStatus.DRAFT) {
          throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'Shipment has already been dispatched.');
        }

        const lock = await tx.shipment.updateMany({
          where: { id: shipment.id, status: ShipmentStatus.DRAFT, version: shipment.version },
          data: { version: { increment: 1 } },
        });
        if (lock.count === 0) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Shipment was already dispatched.');
        }

        let totalCogsPaise = 0;

        for (const line of shipment.lines) {
          const qty = Number(line.dispatchQuantity);
          const bal = await findInventoryBalance(tx, {
            organizationId: shipment.organizationId,
            productId: line.productId,
            variantId: line.salesOrderLine.variantId,
            warehouseId: shipment.warehouseId,
          });
          if (!bal) {
            throw new AppError(422, ERROR_CODES.INSUFFICIENT_STOCK, 'Inventory balance not found for dispatch.');
          }

          const avgCost = Number(bal.averageUnitCostPaise);
          const cogsPaise = Math.round(qty * avgCost);
          totalCogsPaise += cogsPaise;

          const newOnHand = Number(bal.onHandQuantity) - qty;
          const newReserved = Math.max(0, Number(bal.reservedQuantity) - qty);
          const newCarrying = Math.max(0, bal.carryingValuePaise - cogsPaise);

          if (newOnHand < 0) {
            throw new AppError(422, ERROR_CODES.INSUFFICIENT_STOCK, 'Dispatch would result in negative on-hand stock.');
          }

          await tx.inventoryBalance.update({
            where: { id: bal.id },
            data: {
              onHandQuantity: newOnHand,
              reservedQuantity: newReserved,
              carryingValuePaise: newCarrying,
            },
          });

          await tx.shipmentLine.update({
            where: { id: line.id },
            data: { unitCostPaise: avgCost, cogsPaise },
          });

          await tx.salesOrderLine.update({
            where: { id: line.salesOrderLineId },
            data: { dispatchedQuantity: { increment: qty } },
          });

          const movNum = await nextDocumentNumber(tx, shipment.organizationId, 'MOV');
          await tx.stockMovement.create({
            data: {
              organizationId: shipment.organizationId,
              movementNumber: movNum,
              productId: line.productId,
              variantId: line.salesOrderLine.variantId,
              warehouseId: shipment.warehouseId,
              movementType: StockMovementType.SALES_DISPATCH,
              referenceType: 'SHIPMENT',
              referenceId: shipment.id,
              referenceNumber: shipment.shipmentNumber,
              quantityIn: 0,
              quantityOut: qty,
              unitCostPaise: avgCost,
              movementValuePaise: cogsPaise,
              runningBalance: newOnHand,
              createdByUserId: req.auth!.userId,
            },
          });
        }

        // Post COGS Accounting Journal: Debit 5000 COGS, Credit 1200 Inventory
        if (totalCogsPaise > 0) {
          const [cogsAcc, invAcc, period] = await Promise.all([
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: shipment.organizationId, code: '5000' } } }),
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: shipment.organizationId, code: '1200' } } }),
            tx.financialPeriod.findFirst({ where: { organizationId: shipment.organizationId, status: 'OPEN' } }),
          ]);
          if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period.');

          const jNum = await nextDocumentNumber(tx, shipment.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
          await tx.journalEntry.create({
            data: {
              organizationId: shipment.organizationId,
              journalNumber: jNum,
              journalDate: shipment.shipmentDate,
              financialPeriodId: period.id,
              branchId: shipment.salesOrder.branchId,
              departmentId: shipment.salesOrder.departmentId,
              referenceType: 'SHIPMENT',
              referenceId: shipment.id,
              referenceNumber: shipment.shipmentNumber,
              sourcePostingKey: `SHP_DISPATCH_${shipment.id}`,
              description: `COGS for Shipment ${shipment.shipmentNumber}`,
              totalDebitPaise: totalCogsPaise,
              totalCreditPaise: totalCogsPaise,
              status: JournalStatus.POSTED,
              isSystemGenerated: true,
              createdByUserId: req.auth!.userId,
              postedByUserId: req.auth!.userId,
              postedAt: new Date(),
              lines: {
                create: [
                  { accountId: cogsAcc.id, description: `COGS - ${shipment.shipmentNumber}`, debitPaise: totalCogsPaise, creditPaise: 0 },
                  { accountId: invAcc.id, description: `Inventory dispatched - ${shipment.shipmentNumber}`, debitPaise: 0, creditPaise: totalCogsPaise },
                ],
              },
            },
          });
        }

        await tx.salesOrder.update({
          where: { id: shipment.salesOrderId },
          data: {
            status: SalesOrderStatus.DISPATCHED,
            fulfillmentStatus: FulfillmentStatus.DISPATCHED,
          },
        });

        if (shipment.fulfillmentId) {
          await tx.fulfillment.update({
            where: { id: shipment.fulfillmentId },
            data: { status: FulfillmentStatus.DISPATCHED },
          });
        }

        return tx.shipment.update({
          where: { id: shipment.id },
          data: {
            status: ShipmentStatus.DISPATCHED,
            totalCogsPaise,
            dispatchedAt: new Date(),
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, dispatched, 'Shipment dispatched and COGS recorded.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.post(
  '/shipments/:id/deliver',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const s = await tx.shipment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        });
        if (!s) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shipment not found.');
        if (s.status !== ShipmentStatus.DISPATCHED && s.status !== ShipmentStatus.IN_TRANSIT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Shipment must be dispatched first.');
        }
        await tx.salesOrder.update({
          where: { id: s.salesOrderId },
          data: { status: SalesOrderStatus.DELIVERED },
        });
        return tx.shipment.update({
          where: { id: s.id },
          data: { status: ShipmentStatus.DELIVERED, deliveredAt: new Date() },
        });
      });
      return sendSuccess(res, updated, 'Shipment marked as delivered.');
    } catch (err) {
      next(err);
    }
  }
);

salesRouter.get('/shipments/:id/pdf', async (req, res, next) => {
  try {
    const shp = await prisma.shipment.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: { organization: true, warehouse: true, salesOrder: { include: { customer: true } }, lines: true },
    });
    if (!shp) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Shipment not found.');
    const pdf = await generateErpPdfBuffer({
      organizationName: shp.organization.name,
      title: 'DELIVERY NOTE',
      documentNumber: shp.shipmentNumber,
      dateLabel: shp.shipmentDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Sales Order', value: shp.salesOrder.orderNumber },
        { label: 'Customer', value: shp.salesOrder.customer.name },
        { label: 'Carrier', value: shp.carrierName },
        { label: 'Tracking', value: shp.trackingNumber || 'N/A' },
        { label: 'Status', value: shp.status },
      ],
      columns: [
        { header: 'Line ID', width: 200 },
        { header: 'Dispatch Qty', width: 150, align: 'right' },
        { header: 'COGS', width: 165, align: 'right' },
      ],
      rows: shp.lines.map((l) => [l.id.slice(0, 8), String(Number(l.dispatchQuantity)), formatINR(l.cogsPaise)]),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${shp.shipmentNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// SALES RETURNS
// ============================================================================
salesRouter.get('/returns', async (req, res, next) => {
  try {
    const items = await prisma.salesReturn.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        customer: { select: { name: true } },
        salesOrder: { select: { orderNumber: true } },
        lines: { include: { variant: { select: { sku: true, variantName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

salesRouter.post(
  '/returns',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        customerId: z.string().uuid(),
        salesOrderId: z.string().uuid(),
        shipmentId: z.string().uuid(),
        warehouseId: z.string().uuid(),
        reason: z.string().min(2),
        lines: z.array(z.object({
          productId: z.string().uuid(),
          variantId: z.string().uuid().optional().nullable(),
          salesOrderLineId: z.string().uuid().optional(),
          returnQuantity: z.number().positive(),
          unitPricePaise: z.number().int().positive(),
          condition: z.string().default('RESELLABLE'),
        })).min(1),
      });
      const body = schema.parse(req.body);
      const created = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "Shipment"
          WHERE "id" = ${body.shipmentId}::uuid AND "organizationId" = ${req.auth!.organizationId}::uuid
          FOR UPDATE
        `;
        const order = await tx.salesOrder.findFirst({
          where: {
            id: body.salesOrderId,
            organizationId: req.auth!.organizationId,
            customerId: body.customerId,
            warehouseId: body.warehouseId,
          },
          include: {
            shipments: {
              where: { id: body.shipmentId },
              include: {
                lines: {
                  include: {
                    salesOrderLine: { include: { product: { include: { unit: true } } } },
                  },
                },
              },
            },
          },
        });
        const shipment = order?.shipments[0];
        if (
          !order ||
          !shipment ||
          (shipment.status !== ShipmentStatus.DISPATCHED &&
            shipment.status !== ShipmentStatus.IN_TRANSIT &&
            shipment.status !== ShipmentStatus.DELIVERED)
        ) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Sales return must reference a dispatched shipment for the selected order, customer, and warehouse.');
        }

        const quantityBySku = (productId: string, variantId: string | null) => `${productId}:${variantId ?? ''}`;
        const dispatchedBySku = new Map<string, Prisma.Decimal>();
        for (const shipmentLine of shipment.lines) {
          const orderLine = shipmentLine.salesOrderLine;
          const key = quantityBySku(orderLine.productId, orderLine.variantId);
          dispatchedBySku.set(
            key,
            (dispatchedBySku.get(key) ?? new Prisma.Decimal(0)).add(shipmentLine.dispatchQuantity)
          );
        }
        const priorReturns = await tx.salesReturnLine.findMany({
          where: {
            salesReturn: {
              shipmentId: shipment.id,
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
          const matches = shipment.lines.filter((shipmentLine) => {
            const orderLine = shipmentLine.salesOrderLine;
            return orderLine.productId === line.productId &&
              (orderLine.variantId ?? null) === (line.variantId ?? null) &&
              (!line.salesOrderLineId || orderLine.id === line.salesOrderLineId);
          });
          if (matches.length !== 1) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Sales return item does not uniquely match a dispatched sales order SKU.');
          }
          const shipmentLine = matches[0];
          const orderLine = shipmentLine.salesOrderLine;
          const key = quantityBySku(orderLine.productId, orderLine.variantId);
          const returnQuantity = new Prisma.Decimal(line.returnQuantity);
          const accumulatedQuantity = (previouslyReturnedBySku.get(key) ?? new Prisma.Decimal(0))
            .add(returnedInRequestBySku.get(key) ?? new Prisma.Decimal(0))
            .add(returnQuantity);
          if (accumulatedQuantity.gt(dispatchedBySku.get(key) ?? new Prisma.Decimal(0))) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Sales return quantity exceeds the dispatched quantity.');
          }
          returnedInRequestBySku.set(
            key,
            (returnedInRequestBySku.get(key) ?? new Prisma.Decimal(0)).add(returnQuantity)
          );
          if (!orderLine.product.unit.allowsFractionalQuantity && !Number.isInteger(line.returnQuantity)) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${orderLine.product.unit.symbol}" does not allow fractional quantities.`);
          }
          return {
            productId: orderLine.productId,
            variantId: orderLine.variantId,
            returnQuantity: line.returnQuantity,
            condition: line.condition,
            unitPricePaise: line.unitPricePaise,
            lineTotalPaise: Math.round(line.returnQuantity * line.unitPricePaise),
          };
        });
        const returnNumber = await nextDocumentNumber(tx, req.auth!.organizationId, DOC_PREFIXES.SALES_RETURN);
        const totalPaise = body.lines.reduce((s, l) => s + Math.round(l.returnQuantity * l.unitPricePaise), 0);
        return tx.salesReturn.create({
          data: {
            organizationId: req.auth!.organizationId,
            returnNumber,
            customerId: body.customerId,
            salesOrderId: body.salesOrderId,
            shipmentId: body.shipmentId,
            warehouseId: body.warehouseId,
            returnDate: new Date(),
            reason: body.reason,
            totalPaise,
            createdByUserId: req.auth!.userId,
            lines: { create: lineData },
          },
          include: { lines: true },
        });
      }, { maxWait: 10000, timeout: 25000 });
      return sendSuccess(res, created, 'Sales return created.', 201);
    } catch (err) {
      next(err);
    }
  }
);
