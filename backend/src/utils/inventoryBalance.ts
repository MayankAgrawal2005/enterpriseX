import { Prisma } from '@prisma/client';

export async function findInventoryBalance(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    productId: string;
    variantId?: string | null;
    warehouseId: string;
  }
) {
  return tx.inventoryBalance.findFirst({
    where: {
      organizationId: params.organizationId,
      productId: params.productId,
      variantId: params.variantId ?? null,
      warehouseId: params.warehouseId,
    },
  });
}

export async function upsertInventoryBalance(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    productId: string;
    variantId?: string | null;
    warehouseId: string;
    onHandQuantity: number;
    reservedQuantity?: number;
    inTransitQuantity?: number;
    averageUnitCostPaise: number;
    carryingValuePaise: number;
  }
) {
  const existing = await findInventoryBalance(tx, params);
  if (existing) {
    return tx.inventoryBalance.update({
      where: { id: existing.id },
      data: {
        onHandQuantity: params.onHandQuantity,
        ...(params.reservedQuantity !== undefined ? { reservedQuantity: params.reservedQuantity } : {}),
        ...(params.inTransitQuantity !== undefined ? { inTransitQuantity: params.inTransitQuantity } : {}),
        averageUnitCostPaise: params.averageUnitCostPaise,
        carryingValuePaise: params.carryingValuePaise,
      },
    });
  }
  return tx.inventoryBalance.create({
    data: {
      organizationId: params.organizationId,
      productId: params.productId,
      variantId: params.variantId ?? null,
      warehouseId: params.warehouseId,
      onHandQuantity: params.onHandQuantity,
      reservedQuantity: params.reservedQuantity ?? 0,
      inTransitQuantity: params.inTransitQuantity ?? 0,
      averageUnitCostPaise: params.averageUnitCostPaise,
      carryingValuePaise: params.carryingValuePaise,
    },
  });
}
