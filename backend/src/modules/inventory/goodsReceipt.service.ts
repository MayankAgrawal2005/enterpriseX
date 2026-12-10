import {
  GoodsReceiptStatus,
  JournalStatus,
  Prisma,
  PurchaseOrderStatus,
  StockMovementType,
} from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES } from '@enterprisex/shared';
import { AppError } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { createOutboxEvent, recordAuditEvent } from '../../utils/audit';

export async function postGoodsReceiptAtomic(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    goodsReceiptId: string;
    actorUserId: string;
    actorRole: string;
    requestId: string;
    injectTestFailureAfterStock?: boolean;
  }
) {
  const grn = await tx.goodsReceipt.findFirst({
    where: { id: params.goodsReceiptId, organizationId: params.organizationId },
    include: {
      lines: { include: { purchaseOrderLine: true, product: true } },
      purchaseOrder: true,
      warehouse: true,
    },
  });

  if (!grn) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Goods receipt not found.');
  if (grn.status === GoodsReceiptStatus.POSTED) {
    throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'This goods receipt has already been posted.');
  }
  if (grn.status !== GoodsReceiptStatus.DRAFT) {
    throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft goods receipts can be posted.');
  }

  const po = grn.purchaseOrder;
  if (
    po.status !== PurchaseOrderStatus.ISSUED &&
    po.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED
  ) {
    throw new AppError(400, ERROR_CODES.PO_NOT_APPROVED, 'Purchase order is not in an issuable/receivable state.');
  }

  // Optimistic lock on GRN
  const grnLock = await tx.goodsReceipt.updateMany({
    where: { id: grn.id, status: GoodsReceiptStatus.DRAFT, version: grn.version },
    data: { version: { increment: 1 } },
  });
  if (grnLock.count === 0) {
    throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'Goods receipt was already posted or modified.');
  }

  let totalAcceptedPaise = 0;

  for (const line of grn.lines) {
    const received = Number(line.receivedQuantity);
    const accepted = Number(line.acceptedQuantity);
    const rejected = Number(line.rejectedQuantity);

    if (received <= 0 || Math.abs(accepted + rejected - received) > 0.0001) {
      throw new AppError(422, ERROR_CODES.INVALID_QUANTITY, 'Accepted + rejected quantity must equal received quantity.');
    }

    const poLine = await tx.purchaseOrderLine.findUniqueOrThrow({
      where: { id: line.purchaseOrderLineId },
    });
    const remaining = Number(poLine.orderedQuantity) - Number(poLine.receivedQuantity);
    if (accepted > remaining + 0.0001) {
      throw new AppError(
        422,
        ERROR_CODES.EXCEEDS_REMAINING_QUANTITY,
        `Received quantity exceeds remaining quantity for ${line.product.name}.`
      );
    }

    if (accepted > 0) {
      // Lock or create InventoryBalance row
      const existingBal = await tx.inventoryBalance.findUnique({
        where: {
          organizationId_productId_warehouseId: {
            organizationId: params.organizationId,
            productId: line.productId,
            warehouseId: grn.warehouseId,
          },
        },
      });

      const oldQty = existingBal ? Number(existingBal.onHandQuantity) : 0;
      const oldAvgCost = existingBal ? Number(existingBal.averageUnitCostPaise) : 0;
      const oldCarrying = existingBal ? existingBal.carryingValuePaise : 0;

      const receiptValuePaise = Math.round(accepted * line.unitCostPaise);
      const newQty = oldQty + accepted;
      const newCarrying = oldCarrying + receiptValuePaise;
      const newAvgCost = newQty > 0 ? newCarrying / newQty : line.unitCostPaise;

      totalAcceptedPaise += receiptValuePaise;

      await tx.inventoryBalance.upsert({
        where: {
          organizationId_productId_warehouseId: {
            organizationId: params.organizationId,
            productId: line.productId,
            warehouseId: grn.warehouseId,
          },
        },
        update: {
          onHandQuantity: newQty,
          averageUnitCostPaise: newAvgCost,
          carryingValuePaise: newCarrying,
        },
        create: {
          organizationId: params.organizationId,
          productId: line.productId,
          warehouseId: grn.warehouseId,
          onHandQuantity: newQty,
          reservedQuantity: 0,
          inTransitQuantity: 0,
          averageUnitCostPaise: newAvgCost,
          carryingValuePaise: newCarrying,
        },
      });

      const movNumber = await nextDocumentNumber(tx, params.organizationId, 'MOV');
      await tx.stockMovement.create({
        data: {
          organizationId: params.organizationId,
          movementNumber: movNumber,
          productId: line.productId,
          warehouseId: grn.warehouseId,
          movementType: StockMovementType.PURCHASE_RECEIPT,
          referenceType: 'GOODS_RECEIPT',
          referenceId: grn.id,
          referenceNumber: grn.grnNumber,
          quantityIn: accepted,
          quantityOut: 0,
          unitCostPaise: line.unitCostPaise,
          movementValuePaise: receiptValuePaise,
          runningBalance: newQty,
          createdByUserId: params.actorUserId,
        },
      });

      await tx.purchaseOrderLine.update({
        where: { id: poLine.id },
        data: { receivedQuantity: Number(poLine.receivedQuantity) + accepted },
      });

      // Resolve low-stock alerts if stock is now above reorder level
      const reserved = existingBal ? Number(existingBal.reservedQuantity) : 0;
      const available = newQty - reserved;
      if (available >= Number(line.product.reorderLevel)) {
        await tx.inventoryAlert.updateMany({
          where: {
            organizationId: params.organizationId,
            productId: line.productId,
            warehouseId: grn.warehouseId,
            status: 'ACTIVE',
          },
          data: { status: 'RESOLVED', resolvedAt: new Date() },
        });
      }
    }
  }

  if (params.injectTestFailureAfterStock) {
    throw new Error('INJECTED_TEST_FAILURE_AFTER_STOCK_MOVEMENT');
  }

  // Update PO status
  const updatedPoLines = await tx.purchaseOrderLine.findMany({
    where: { purchaseOrderId: po.id },
  });
  const allReceived = updatedPoLines.every(
    (l) => Number(l.receivedQuantity) >= Number(l.orderedQuantity) - 0.0001
  );
  await tx.purchaseOrder.update({
    where: { id: po.id },
    data: {
      status: allReceived ? PurchaseOrderStatus.RECEIVED : PurchaseOrderStatus.PARTIALLY_RECEIVED,
    },
  });

  // Post Inventory / GRNI Accounting Journal
  if (totalAcceptedPaise > 0) {
    const [invAccount, grniAccount, period] = await Promise.all([
      tx.account.findUniqueOrThrow({
        where: { organizationId_code: { organizationId: params.organizationId, code: '1200' } },
      }),
      tx.account.findUniqueOrThrow({
        where: { organizationId_code: { organizationId: params.organizationId, code: '2100' } },
      }),
      tx.financialPeriod.findFirst({
        where: {
          organizationId: params.organizationId,
          status: 'OPEN',
          startDate: { lte: grn.receiptDate },
          endDate: { gte: grn.receiptDate },
        },
      }),
    ]);

    if (!period) {
      throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period covers the receipt date.');
    }

    const journalNumber = await nextDocumentNumber(tx, params.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
    await tx.journalEntry.create({
      data: {
        organizationId: params.organizationId,
        journalNumber,
        journalDate: grn.receiptDate,
        financialPeriodId: period.id,
        branchId: po.branchId,
        departmentId: po.departmentId,
        referenceType: 'GOODS_RECEIPT',
        referenceId: grn.id,
        referenceNumber: grn.grnNumber,
        sourcePostingKey: `GRN_POST_${grn.id}`,
        description: `Goods Receipt ${grn.grnNumber} against PO ${po.poNumber}`,
        totalDebitPaise: totalAcceptedPaise,
        totalCreditPaise: totalAcceptedPaise,
        status: JournalStatus.POSTED,
        isSystemGenerated: true,
        createdByUserId: params.actorUserId,
        postedByUserId: params.actorUserId,
        postedAt: new Date(),
        lines: {
          create: [
            {
              accountId: invAccount.id,
              description: `Inventory received - ${grn.grnNumber}`,
              debitPaise: totalAcceptedPaise,
              creditPaise: 0,
            },
            {
              accountId: grniAccount.id,
              description: `GRNI accrual - ${grn.grnNumber}`,
              debitPaise: 0,
              creditPaise: totalAcceptedPaise,
            },
          ],
        },
      },
    });
  }

  const postedGrn = await tx.goodsReceipt.update({
    where: { id: grn.id },
    data: {
      status: GoodsReceiptStatus.POSTED,
      totalAcceptedPaise,
      postedAt: new Date(),
    },
    include: { lines: true },
  });

  await createOutboxEvent(tx, {
    organizationId: params.organizationId,
    eventType: 'GOODS_RECEIPT_POSTED',
    aggregateType: 'GoodsReceipt',
    aggregateId: grn.id,
    payload: { grnNumber: grn.grnNumber, poNumber: po.poNumber, totalAcceptedPaise },
  });

  await recordAuditEvent(tx, {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: 'GRN_POSTED',
    module: 'INVENTORY',
    entityType: 'GoodsReceipt',
    entityId: grn.id,
    entityReference: grn.grnNumber,
    requestId: params.requestId,
  });

  return postedGrn;
}
