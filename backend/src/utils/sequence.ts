import { Prisma } from '@prisma/client';

/**
 * Atomically allocates the next document number within an active database transaction.
 */
export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  organizationId: string,
  prefix: string,
  fiscalYear = 'ALL'
): Promise<string> {
  const seq = await tx.documentSequence.upsert({
    where: {
      organizationId_prefix_fiscalYear: {
        organizationId,
        prefix,
        fiscalYear,
      },
    },
    update: {
      lastNumber: { increment: 1 },
    },
    create: {
      organizationId,
      prefix,
      fiscalYear,
      lastNumber: 1,
    },
  });

  const padded = String(seq.lastNumber).padStart(4, '0');
  return `${prefix}-${padded}`;
}
