import { AccountStatus, RecordStatus } from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../config/prisma';
import { AppError } from './errors';

export type LimitedResource = 'STAFF' | 'BRANCH' | 'WAREHOUSE' | 'PRODUCT';

export async function assertPlanLimit(organizationId: string, resource: LimitedResource) {
  const subscription = await prisma.companySubscription.findFirst({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    include: { plan: true },
  });

  if (!subscription) {
    return;
  }

  if (subscription.status === 'SUSPENDED' || subscription.status === 'CANCELLED') {
    throw new AppError(
      403,
      ERROR_CODES.FORBIDDEN,
      'Your organization subscription is not active. Please contact platform support.'
    );
  }

  if (resource === 'STAFF') {
    const count = await prisma.user.count({
      where: { organizationId, accountStatus: AccountStatus.ACTIVE },
    });
    if (count >= subscription.plan.maxActiveStaff) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        `Active staff limit (${subscription.plan.maxActiveStaff}) reached for your ${subscription.plan.name} plan.`
      );
    }
  } else if (resource === 'BRANCH') {
    const count = await prisma.branch.count({
      where: { organizationId, status: RecordStatus.ACTIVE },
    });
    if (count >= subscription.plan.maxActiveBranches) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        `Active branch limit (${subscription.plan.maxActiveBranches}) reached for your ${subscription.plan.name} plan.`
      );
    }
  } else if (resource === 'WAREHOUSE') {
    const count = await prisma.warehouse.count({
      where: { organizationId, status: RecordStatus.ACTIVE },
    });
    if (count >= subscription.plan.maxActiveWarehouses) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        `Active warehouse limit (${subscription.plan.maxActiveWarehouses}) reached for your ${subscription.plan.name} plan.`
      );
    }
  } else if (resource === 'PRODUCT') {
    const count = await prisma.product.count({
      where: { organizationId, status: RecordStatus.ACTIVE },
    });
    if (count >= subscription.plan.maxActiveProducts) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        `Active product limit (${subscription.plan.maxActiveProducts}) reached for your ${subscription.plan.name} plan.`
      );
    }
  }
}
