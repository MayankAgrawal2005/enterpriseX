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
      ...(req.auth!.role === UserRole.DEPARTMENT_MANAGER && req.auth!.departmentIds.length > 0
        ? { OR: [{ departmentId: null }, { departmentId: { in: req.auth!.departmentIds } }] }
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
