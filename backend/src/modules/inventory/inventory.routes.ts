import { Router } from 'express';
import { z } from 'zod';
import {
  ApprovalTransactionType,
  GoodsReceiptStatus,
  JournalStatus,
  PurchaseOrderStatus,
  QualityStatus,
  RecordStatus,
  StockAdjustmentStatus,
  StockAdjustmentType,
  StockMovementType,
  StockTransferStatus,
  UserRole,
} from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES, formatINR } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { assertWarehouseAccess, authenticate, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { recordAuditEvent } from '../../utils/audit';
import { postGoodsReceiptAtomic } from './goodsReceipt.service';
import { createApprovalRequestForTransaction } from '../approvals/approval.service';
import { generateErpPdfBuffer } from '../../utils/pdf';
import { findInventoryBalance, upsertInventoryBalance } from '../../utils/inventoryBalance';
import { resolveStockableProduct } from '../../utils/stockableProduct';

export const inventoryRouter = Router();
inventoryRouter.use(authenticate);

// ---- Incoming POs ----
inventoryRouter.get('/incoming-orders', async (req, res, next) => {
  try {
    const where = {
      organizationId: req.auth!.organizationId,
      status: { in: [PurchaseOrderStatus.ISSUED, PurchaseOrderStatus.PARTIALLY_RECEIVED] },
      ...(req.auth!.role === UserRole.WAREHOUSE_OPERATOR && req.auth!.warehouseIds.length > 0
        ? { warehouseId: { in: req.auth!.warehouseIds } }
        : {}),
    };
    const pos = await prisma.purchaseOrder.findMany({
      where,
      include: {
        vendor: { select: { id: true, name: true, code: true } },
        warehouse: { select: { id: true, name: true, code: true } },
        lines: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
            variant: { select: { sku: true, variantName: true } },
          },
        },
      },
      orderBy: { expectedDeliveryDate: 'asc' },
    });
    return sendSuccess(res, pos);
  } catch (err) {
    next(err);
  }
});

// ---- Goods Receipts ----
inventoryRouter.get('/goods-receipts', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const where = { organizationId: req.auth!.organizationId };
    const [items, total] = await Promise.all([
      prisma.goodsReceipt.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          vendor: { select: { id: true, name: true } },
          warehouse: { select: { id: true, name: true } },
          purchaseOrder: { select: { id: true, poNumber: true } },
          lines: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              variant: { select: { sku: true, variantName: true } },
            },
          },
        },
      }),
      prisma.goodsReceipt.count({ where }),
    ]);
    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post(
  '/goods-receipts',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const schema = z.object({
        purchaseOrderId: z.string().uuid(),
        receiptDate: z.string().optional(),
        deliveryNoteNumber: z.string().min(1),
        vehicleNumber: z.string().optional(),
        notes: z.string().optional(),
        postImmediately: z.boolean().optional().default(false),
        lines: z
          .array(
            z.object({
              purchaseOrderLineId: z.string().uuid(),
              receivedQuantity: z.number().positive(),
              acceptedQuantity: z.number().nonnegative(),
              rejectedQuantity: z.number().nonnegative().default(0),
              rejectionReason: z.string().optional(),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const po = await tx.purchaseOrder.findFirst({
          where: { id: body.purchaseOrderId, organizationId: orgId },
          include: { lines: { include: { product: { include: { unit: true } } } } },
        });
        if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');
        assertWarehouseAccess(req.auth!, po.warehouseId);

        if (
          po.status !== PurchaseOrderStatus.ISSUED &&
          po.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
        ) {
          throw new AppError(400, ERROR_CODES.PO_NOT_APPROVED, 'This purchase order is not issued for receiving.');
        }

        const grnNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.GOODS_RECEIPT);
        const lineData = body.lines.map((l) => {
          const poLine = po.lines.find((pl) => pl.id === l.purchaseOrderLineId);
          if (!poLine) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'PO line not found.');
          if (
            poLine.product?.unit &&
            !poLine.product.unit.allowsFractionalQuantity &&
            (!Number.isInteger(l.receivedQuantity) || !Number.isInteger(l.acceptedQuantity) || !Number.isInteger(l.rejectedQuantity))
          ) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${poLine.product.unit.symbol}" does not allow fractional quantities.`);
          }
          if (l.rejectedQuantity > 0 && !l.rejectionReason) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Rejection reason is required when rejected quantity is positive.');
          }
          const qualityStatus =
            l.rejectedQuantity === 0
              ? QualityStatus.ACCEPTED
              : l.acceptedQuantity === 0
              ? QualityStatus.REJECTED
              : QualityStatus.PARTIALLY_ACCEPTED;

          return {
            purchaseOrderLineId: poLine.id,
            productId: poLine.productId,
            variantId: poLine.variantId,
            receivedQuantity: l.receivedQuantity,
            acceptedQuantity: l.acceptedQuantity,
            rejectedQuantity: l.rejectedQuantity,
            unitCostPaise: poLine.unitPricePaise,
            qualityStatus,
            rejectionReason: l.rejectionReason || null,
          };
        });

        const grn = await tx.goodsReceipt.create({
          data: {
            organizationId: orgId,
            grnNumber,
            purchaseOrderId: po.id,
            vendorId: po.vendorId,
            warehouseId: po.warehouseId,
            receiptDate: body.receiptDate ? new Date(body.receiptDate) : new Date(),
            deliveryNoteNumber: body.deliveryNoteNumber,
            vehicleNumber: body.vehicleNumber || null,
            receivedByUserId: req.auth!.userId,
            notes: body.notes || null,
            status: GoodsReceiptStatus.DRAFT,
            lines: { create: lineData },
          },
          include: { lines: true },
        });

        if (body.postImmediately) {
          return postGoodsReceiptAtomic(tx, {
            organizationId: orgId,
            goodsReceiptId: grn.id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            requestId: res.locals.requestId as string,
            injectTestFailureAfterStock:
              env.NODE_ENV === 'test' && req.headers['x-test-inject-failure'] === 'AFTER_STOCK_MOVEMENT',
          });
        }

        return grn;
      }, { maxWait: 10000, timeout: 25000 });

      return sendSuccess(res, created, 'Goods receipt saved successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.post(
  '/goods-receipts/:id/post',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const posted = await prisma.$transaction(
        (tx) =>
          postGoodsReceiptAtomic(tx, {
            organizationId: req.auth!.organizationId,
            goodsReceiptId: String(req.params.id),
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            requestId: res.locals.requestId as string,
            injectTestFailureAfterStock:
              env.NODE_ENV === 'test' && req.headers['x-test-inject-failure'] === 'AFTER_STOCK_MOVEMENT',
          }),
        { maxWait: 10000, timeout: 25000 }
      );
      return sendSuccess(res, posted, 'Goods receipt posted successfully.');
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.get('/goods-receipts/:id/pdf', async (req, res, next) => {
  try {
    const grn = await prisma.goodsReceipt.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        organization: true,
        vendor: true,
        warehouse: true,
        purchaseOrder: true,
        lines: { include: { product: true, variant: { select: { sku: true, variantName: true } } } },
      },
    });
    if (!grn) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Goods receipt not found.');

    const pdf = await generateErpPdfBuffer({
      organizationName: grn.organization.name,
      title: 'GOODS RECEIPT NOTE',
      documentNumber: grn.grnNumber,
      dateLabel: grn.receiptDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Purchase Order', value: grn.purchaseOrder.poNumber },
        { label: 'Vendor', value: grn.vendor.name },
        { label: 'Warehouse', value: grn.warehouse.name },
        { label: 'Delivery Note', value: grn.deliveryNoteNumber },
        { label: 'Status', value: grn.status },
      ],
      columns: [
        { header: 'SKU', width: 80 },
        { header: 'Product', width: 175 },
        { header: 'Received', width: 65, align: 'right' },
        { header: 'Accepted', width: 65, align: 'right' },
        { header: 'Rejected', width: 60, align: 'right' },
        { header: 'Unit Cost', width: 70, align: 'right' },
      ],
      rows: grn.lines.map((l) => [
        l.variant?.sku ?? l.product.sku,
        l.variant ? `${l.product.name} (${l.variant.variantName})` : l.product.name,
        String(Number(l.receivedQuantity)),
        String(Number(l.acceptedQuantity)),
        String(Number(l.rejectedQuantity)),
        formatINR(l.unitCostPaise),
      ]),
      totals: [{ label: 'Accepted Value', value: formatINR(grn.totalAcceptedPaise), bold: true }],
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${grn.grnNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// ---- Stock Overview ----
inventoryRouter.get('/stock', async (req, res, next) => {
  try {
    const warehouseId = req.query.warehouseId ? String(req.query.warehouseId) : undefined;
    const search = String(req.query.search || '').trim();
    if (warehouseId) assertWarehouseAccess(req.auth!, warehouseId);

    const balances = await prisma.inventoryBalance.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        ...(warehouseId ? { warehouseId } : {}),
        ...(search
          ? {
              product: {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { sku: { contains: search, mode: 'insensitive' } },
                ],
              },
            }
          : {}),
      },
      include: {
        product: { include: { category: true, unit: true } },
        variant: { select: { id: true, sku: true, variantName: true, reorderLevel: true } },
        warehouse: true,
      },
      orderBy: [{ warehouse: { code: 'asc' } }, { product: { sku: 'asc' } }],
    });

    const items = balances.map((b) => {
      const onHand = Number(b.onHandQuantity);
      const reserved = Number(b.reservedQuantity);
      const available = onHand - reserved;
      const reorder = b.variant ? Number(b.variant.reorderLevel) : Number(b.product.reorderLevel);
      const stockStatus =
        available <= 0 ? 'OUT_OF_STOCK' : available <= reorder ? 'LOW_STOCK' : 'IN_STOCK';
      return {
        id: b.id,
        productId: b.productId,
        variantId: b.variantId,
        sku: b.variant ? b.variant.sku : b.product.sku,
        productName: b.variant ? `${b.product.name} (${b.variant.variantName})` : b.product.name,
        categoryName: b.product.category.name,
        unitSymbol: b.product.unit.symbol,
        warehouseId: b.warehouseId,
        warehouseName: b.warehouse.name,
        onHandQuantity: onHand,
        reservedQuantity: reserved,
        availableQuantity: available,
        inTransitQuantity: Number(b.inTransitQuantity),
        averageUnitCostPaise: Math.round(Number(b.averageUnitCostPaise)),
        carryingValuePaise: b.carryingValuePaise,
        reorderLevel: reorder,
        stockStatus,
      };
    });

    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

// ---- Stock Ledger ----
inventoryRouter.get('/ledger', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const where = {
      organizationId: req.auth!.organizationId,
      ...(req.query.productId ? { productId: String(req.query.productId) } : {}),
      ...(req.query.warehouseId ? { warehouseId: String(req.query.warehouseId) } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { sku: true, name: true } },
          variant: { select: { sku: true, variantName: true } },
          warehouse: { select: { code: true, name: true } },
        },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

// ---- Stock Transfers ----
inventoryRouter.get('/transfers', async (req, res, next) => {
  try {
    const items = await prisma.stockTransfer.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { sourceWarehouse: true, destinationWarehouse: true, lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post(
  '/transfers',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const schema = z.object({
        sourceWarehouseId: z.string().uuid(),
        destinationWarehouseId: z.string().uuid(),
        reason: z.string().min(2),
        notes: z.string().optional(),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              transferQuantity: z.number().positive(),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      if (body.sourceWarehouseId === body.destinationWarehouseId) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Source and destination warehouses cannot be the same.');
      }

      const created = await prisma.$transaction(async (tx) => {
        const [sourceWarehouse, destinationWarehouse] = await Promise.all([
          tx.warehouse.findFirst({
            where: { id: body.sourceWarehouseId, organizationId: req.auth!.organizationId, status: RecordStatus.ACTIVE },
            select: { id: true },
          }),
          tx.warehouse.findFirst({
            where: { id: body.destinationWarehouseId, organizationId: req.auth!.organizationId, status: RecordStatus.ACTIVE },
            select: { id: true },
          }),
        ]);
        if (!sourceWarehouse || !destinationWarehouse) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Source or destination warehouse not found or inactive.');
        }
        assertWarehouseAccess(req.auth!, sourceWarehouse.id);
        assertWarehouseAccess(req.auth!, destinationWarehouse.id);

        const lineData = [];
        for (const line of body.lines) {
          const stockable = await resolveStockableProduct(tx, {
            organizationId: req.auth!.organizationId,
            productId: line.productId,
            variantId: line.variantId,
          });
          if (!stockable.product.unit.allowsFractionalQuantity && !Number.isInteger(line.transferQuantity)) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${stockable.product.unit.symbol}" does not allow fractional quantities.`);
          }
          lineData.push({
            productId: stockable.product.id,
            variantId: stockable.variant?.id ?? null,
            transferQuantity: line.transferQuantity,
          });
        }

        const transferNumber = await nextDocumentNumber(tx, req.auth!.organizationId, DOC_PREFIXES.STOCK_TRANSFER);
        return tx.stockTransfer.create({
          data: {
            organizationId: req.auth!.organizationId,
            transferNumber,
            transferDate: new Date(),
            sourceWarehouseId: body.sourceWarehouseId,
            destinationWarehouseId: body.destinationWarehouseId,
            requestedByUserId: req.auth!.userId,
            reason: body.reason,
            notes: body.notes || null,
            status: StockTransferStatus.APPROVED,
            lines: { create: lineData },
          },
          include: { lines: true },
        });
      });

      return sendSuccess(res, created, 'Stock transfer created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.post(
  '/transfers/:id/dispatch',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const transfer = await tx.stockTransfer.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!transfer) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Transfer not found.');
        assertWarehouseAccess(req.auth!, transfer.sourceWarehouseId);
        if (transfer.status !== StockTransferStatus.APPROVED && transfer.status !== StockTransferStatus.DRAFT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Transfer already dispatched or closed.');
        }

        for (const line of transfer.lines) {
          const bal = await findInventoryBalance(tx, {
            organizationId: req.auth!.organizationId,
            productId: line.productId,
            variantId: line.variantId,
            warehouseId: transfer.sourceWarehouseId,
          });
          const available = bal ? Number(bal.onHandQuantity) - Number(bal.reservedQuantity) : 0;
          const qty = Number(line.transferQuantity);
          if (qty > available) {
            throw new AppError(422, ERROR_CODES.INSUFFICIENT_STOCK, `Insufficient available stock for transfer.`);
          }

          const unitCost = Number(bal!.averageUnitCostPaise);
          const valuePaise = Math.round(qty * unitCost);
          const newOnHand = Number(bal!.onHandQuantity) - qty;
          const newCarrying = Math.max(0, bal!.carryingValuePaise - valuePaise);

          await tx.inventoryBalance.update({
            where: { id: bal!.id },
            data: { onHandQuantity: newOnHand, carryingValuePaise: newCarrying },
          });

          await tx.stockTransferLine.update({
            where: { id: line.id },
            data: { unitCostPaise: unitCost },
          });

          const movNum = await nextDocumentNumber(tx, req.auth!.organizationId, 'MOV');
          await tx.stockMovement.create({
            data: {
              organizationId: req.auth!.organizationId,
              movementNumber: movNum,
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: transfer.sourceWarehouseId,
              movementType: StockMovementType.TRANSFER_OUT,
              referenceType: 'STOCK_TRANSFER',
              referenceId: transfer.id,
              referenceNumber: transfer.transferNumber,
              quantityIn: 0,
              quantityOut: qty,
              unitCostPaise: unitCost,
              movementValuePaise: valuePaise,
              runningBalance: newOnHand,
              createdByUserId: req.auth!.userId,
            },
          });
        }

        return tx.stockTransfer.update({
          where: { id: transfer.id },
          data: { status: StockTransferStatus.IN_TRANSIT, dispatchedAt: new Date() },
        });
      });

      return sendSuccess(res, updated, 'Stock transfer dispatched.');
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.post(
  '/transfers/:id/receive',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const transfer = await tx.stockTransfer.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!transfer) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Transfer not found.');
        assertWarehouseAccess(req.auth!, transfer.destinationWarehouseId);
        if (transfer.status !== StockTransferStatus.IN_TRANSIT) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Transfer must be IN_TRANSIT to be received.');
        }

        for (const line of transfer.lines) {
          const qty = Number(line.transferQuantity);
          const unitCost = Number(line.unitCostPaise);
          const valuePaise = Math.round(qty * unitCost);

          const destBal = await findInventoryBalance(tx, {
            organizationId: req.auth!.organizationId,
            productId: line.productId,
            variantId: line.variantId,
            warehouseId: transfer.destinationWarehouseId,
          });

          const oldQty = destBal ? Number(destBal.onHandQuantity) : 0;
          const oldCarrying = destBal ? destBal.carryingValuePaise : 0;
          const newQty = oldQty + qty;
          const newCarrying = oldCarrying + valuePaise;
          const newAvg = newQty > 0 ? newCarrying / newQty : unitCost;

          await upsertInventoryBalance(tx, {
            organizationId: req.auth!.organizationId,
            productId: line.productId,
            variantId: line.variantId,
            warehouseId: transfer.destinationWarehouseId,
            onHandQuantity: newQty,
            carryingValuePaise: newCarrying,
            averageUnitCostPaise: newAvg,
          });

          const movNum = await nextDocumentNumber(tx, req.auth!.organizationId, 'MOV');
          await tx.stockMovement.create({
            data: {
              organizationId: req.auth!.organizationId,
              movementNumber: movNum,
              productId: line.productId,
              variantId: line.variantId,
              warehouseId: transfer.destinationWarehouseId,
              movementType: StockMovementType.TRANSFER_IN,
              referenceType: 'STOCK_TRANSFER',
              referenceId: transfer.id,
              referenceNumber: transfer.transferNumber,
              quantityIn: qty,
              quantityOut: 0,
              unitCostPaise: unitCost,
              movementValuePaise: valuePaise,
              runningBalance: newQty,
              createdByUserId: req.auth!.userId,
            },
          });
        }

        return tx.stockTransfer.update({
          where: { id: transfer.id },
          data: { status: StockTransferStatus.RECEIVED, receivedAt: new Date() },
        });
      });

      return sendSuccess(res, updated, 'Stock transfer received.');
    } catch (err) {
      next(err);
    }
  }
);

// ---- Stock Adjustments ----
inventoryRouter.get('/adjustments', async (req, res, next) => {
  try {
    const items = await prisma.stockAdjustment.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { warehouse: true, lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post(
  '/adjustments',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const schema = z.object({
        warehouseId: z.string().uuid(),
        adjustmentType: z.nativeEnum(StockAdjustmentType),
        reason: z.string().min(2),
        detailedReason: z.string().min(2),
        submitForApproval: z.boolean().optional().default(true),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              variantId: z.string().uuid().optional().nullable(),
              adjustmentQuantity: z.number().positive(),
              unitCostPaise: z.number().int().nonnegative().optional(),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: body.warehouseId, organizationId: orgId, status: RecordStatus.ACTIVE },
          select: { id: true },
        });
        if (!warehouse) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Warehouse not found or inactive.');
        assertWarehouseAccess(req.auth!, warehouse.id);

        const adjustmentNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.STOCK_ADJUSTMENT);
        const lineData = [];
        let totalValue = 0;

        for (const l of body.lines) {
          const stockable = await resolveStockableProduct(tx, {
            organizationId: orgId,
            productId: l.productId,
            variantId: l.variantId,
          });
          if (!stockable.product.unit.allowsFractionalQuantity && !Number.isInteger(l.adjustmentQuantity)) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Unit "${stockable.product.unit.symbol}" does not allow fractional quantities.`);
          }
          const bal = await findInventoryBalance(tx, {
            organizationId: orgId,
            productId: stockable.product.id,
            variantId: stockable.variant?.id ?? null,
            warehouseId: body.warehouseId,
          });
          const currentQty = bal ? Number(bal.onHandQuantity) : 0;
          const reserved = bal ? Number(bal.reservedQuantity) : 0;
          if (body.adjustmentType === StockAdjustmentType.DECREASE && l.adjustmentQuantity > currentQty - reserved) {
            throw new AppError(422, ERROR_CODES.INSUFFICIENT_STOCK, 'Adjustment decrease cannot consume reserved or negative stock.');
          }
          const unitCost = l.unitCostPaise ?? (bal ? Math.round(Number(bal.averageUnitCostPaise)) : 0);
          const lineValue = Math.round(l.adjustmentQuantity * unitCost);
          totalValue += lineValue;
          lineData.push({
            productId: stockable.product.id,
            variantId: stockable.variant?.id ?? null,
            currentQuantity: currentQty,
            adjustmentQuantity: l.adjustmentQuantity,
            unitCostPaise: unitCost,
            lineValuePaise: lineValue,
          });
        }

        const adj = await tx.stockAdjustment.create({
          data: {
            organizationId: orgId,
            adjustmentNumber,
            adjustmentDate: new Date(),
            warehouseId: body.warehouseId,
            adjustmentType: body.adjustmentType,
            reason: body.reason,
            detailedReason: body.detailedReason,
            createdByUserId: req.auth!.userId,
            status: body.submitForApproval ? StockAdjustmentStatus.PENDING_APPROVAL : StockAdjustmentStatus.DRAFT,
            lines: { create: lineData },
          },
          include: { lines: true },
        });

        if (body.submitForApproval) {
          await createApprovalRequestForTransaction(tx, {
            organizationId: orgId,
            transactionType: ApprovalTransactionType.STOCK_ADJUSTMENT,
            entityId: adj.id,
            entityReference: adj.adjustmentNumber,
            requestedByUserId: req.auth!.userId,
            amountPaise: totalValue,
            requestId: res.locals.requestId as string,
          });
        }

        return adj;
      });

      return sendSuccess(res, created, 'Stock adjustment created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

inventoryRouter.post(
  '/adjustments/:id/post',
  requireRoles(UserRole.ERP_ADMIN, UserRole.WAREHOUSE_OPERATOR),
  async (req, res, next) => {
    try {
      const posted = await prisma.$transaction(async (tx) => {
        const adj = await tx.stockAdjustment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!adj) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Stock adjustment not found.');
        if (adj.status !== StockAdjustmentStatus.APPROVED) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Stock adjustment must be approved before posting.');
        }

        let totalValuePaise = 0;
        for (const l of adj.lines) {
          const existingBal = await findInventoryBalance(tx, {
            organizationId: req.auth!.organizationId,
            productId: l.productId,
            variantId: l.variantId,
            warehouseId: adj.warehouseId,
          });
          const qty = Number(l.adjustmentQuantity);
          const oldQty = existingBal ? Number(existingBal.onHandQuantity) : 0;
          const reserved = existingBal ? Number(existingBal.reservedQuantity) : 0;
          const oldCarrying = existingBal ? existingBal.carryingValuePaise : 0;
          const isInc = adj.adjustmentType === StockAdjustmentType.INCREASE;
          const newQty = isInc ? oldQty + qty : oldQty - qty;
          if (newQty < reserved) {
            throw new AppError(422, ERROR_CODES.INSUFFICIENT_STOCK, 'Adjustment would violate reserved stock.');
          }
          const newCarrying = isInc
            ? oldCarrying + l.lineValuePaise
            : Math.max(0, oldCarrying - l.lineValuePaise);
          totalValuePaise += l.lineValuePaise;

          await upsertInventoryBalance(tx, {
            organizationId: req.auth!.organizationId,
            productId: l.productId,
            variantId: l.variantId,
            warehouseId: adj.warehouseId,
            onHandQuantity: newQty,
            averageUnitCostPaise: newQty > 0 ? newCarrying / newQty : l.unitCostPaise,
            carryingValuePaise: newCarrying,
          });

          const movNum = await nextDocumentNumber(tx, req.auth!.organizationId, 'MOV');
          await tx.stockMovement.create({
            data: {
              organizationId: req.auth!.organizationId,
              movementNumber: movNum,
              productId: l.productId,
              variantId: l.variantId,
              warehouseId: adj.warehouseId,
              movementType: isInc ? StockMovementType.ADJUSTMENT_IN : StockMovementType.ADJUSTMENT_OUT,
              referenceType: 'STOCK_ADJUSTMENT',
              referenceId: adj.id,
              referenceNumber: adj.adjustmentNumber,
              quantityIn: isInc ? qty : 0,
              quantityOut: isInc ? 0 : qty,
              unitCostPaise: l.unitCostPaise,
              movementValuePaise: l.lineValuePaise,
              runningBalance: newQty,
              createdByUserId: req.auth!.userId,
            },
          });
        }

        if (totalValuePaise > 0) {
          const [invAcc, adjAcc, period] = await Promise.all([
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: req.auth!.organizationId, code: '1200' } } }),
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: req.auth!.organizationId, code: '5100' } } }),
            tx.financialPeriod.findFirst({ where: { organizationId: req.auth!.organizationId, status: 'OPEN' } }),
          ]);
          if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period.');
          const jNum = await nextDocumentNumber(tx, req.auth!.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
          const isInc = adj.adjustmentType === StockAdjustmentType.INCREASE;
          await tx.journalEntry.create({
            data: {
              organizationId: req.auth!.organizationId,
              journalNumber: jNum,
              journalDate: adj.adjustmentDate,
              financialPeriodId: period.id,
              referenceType: 'STOCK_ADJUSTMENT',
              referenceId: adj.id,
              referenceNumber: adj.adjustmentNumber,
              sourcePostingKey: `ADJ_POST_${adj.id}`,
              description: `Stock Adjustment ${adj.adjustmentNumber} (${adj.reason})`,
              totalDebitPaise: totalValuePaise,
              totalCreditPaise: totalValuePaise,
              status: JournalStatus.POSTED,
              isSystemGenerated: true,
              createdByUserId: req.auth!.userId,
              postedByUserId: req.auth!.userId,
              postedAt: new Date(),
              lines: {
                create: [
                  { accountId: isInc ? invAcc.id : adjAcc.id, debitPaise: totalValuePaise, creditPaise: 0 },
                  { accountId: isInc ? adjAcc.id : invAcc.id, debitPaise: 0, creditPaise: totalValuePaise },
                ],
              },
            },
          });
        }

        await recordAuditEvent(tx, {
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'STOCK_ADJUSTMENT_POSTED',
          module: 'INVENTORY',
          entityType: 'StockAdjustment',
          entityId: adj.id,
          entityReference: adj.adjustmentNumber,
          requestId: res.locals.requestId as string,
        });

        return tx.stockAdjustment.update({
          where: { id: adj.id },
          data: { status: StockAdjustmentStatus.POSTED, postedAt: new Date() },
        });
      });

      return sendSuccess(res, posted, 'Stock adjustment posted.');
    } catch (err) {
      next(err);
    }
  }
);
