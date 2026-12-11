import { Prisma, ProductType, RecordStatus } from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { AppError } from './errors';

export async function resolveStockableProduct(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; productId: string; variantId?: string | null }
) {
  const product = await tx.product.findFirst({
    where: {
      id: input.productId,
      organizationId: input.organizationId,
      status: RecordStatus.ACTIVE,
    },
    include: { unit: true, taxRate: true },
  });
  if (!product) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product not found or inactive.');
  }

  if (product.productType === ProductType.VARIABLE || product.hasVariants) {
    if (!input.variantId) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Select a stockable product variant.');
    }
    const variant = await tx.productVariant.findFirst({
      where: {
        id: input.variantId,
        productId: product.id,
        organizationId: input.organizationId,
        status: RecordStatus.ACTIVE,
      },
    });
    if (!variant) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Selected variant is invalid or inactive.');
    }
    return {
      product,
      variant,
      skuSnapshot: variant.sku,
      description: `${product.name} — ${variant.variantName}`,
    };
  }

  if (input.variantId) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Simple products cannot include a variant.');
  }
  return {
    product,
    variant: null,
    skuSnapshot: product.sku,
    description: product.name,
  };
}
