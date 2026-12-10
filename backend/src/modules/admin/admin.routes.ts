import { Router } from 'express';
import { z } from 'zod';
import {
  AccountStatus,
  ApprovalTransactionType,
  InvitationStatus,
  RecordStatus,
  UserRole,
} from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES, ORG_ASSIGNABLE_ROLES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requireOrgScope, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { generateOpaqueToken, sha256Hex } from '../../utils/crypto';
import { recordAuditEvent } from '../../utils/audit';
import { nextDocumentNumber } from '../../utils/sequence';
import { assertPlanLimit } from '../../utils/planLimits';
import { sendTransactionalEmail } from '../../integrations/brevo';
import { isRedisHealthy } from '../../config/redis';
import { isPythonServiceHealthy } from '../../integrations/pythonClient';
import { isSupabaseStorageConfigured } from '../../integrations/supabaseStorage';
import { isRazorpayConfigured } from '../../integrations/razorpay';
import {
  fetchVendorMockCatalog,
  fetchVendorMockAvailability,
  submitVendorMockPurchaseOrder,
  getVendorMockOrderStatus,
} from '../../integrations/vendorMock';

export const adminRouter = Router();
adminRouter.use(authenticate, requireOrgScope);

// ---- Organization ----
adminRouter.get('/organization', async (req, res, next) => {
  try {
    const org = await prisma.organization.findUnique({
      where: { id: req.auth!.organizationId },
    });
    return sendSuccess(res, org);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/organization', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      legalName: z.string().min(2).optional(),
      email: z.string().email().optional(),
      phone: z.string().min(5).optional(),
      gstin: z.string().optional().nullable(),
      pan: z.string().optional().nullable(),
      addressLine1: z.string().min(2).optional(),
      addressLine2: z.string().optional().nullable(),
      city: z.string().min(2).optional(),
      state: z.string().min(2).optional(),
      pinCode: z.string().min(4).optional(),
      country: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.organization.update({
      where: { id: req.auth!.organizationId },
      data: body,
    });
    return sendSuccess(res, updated, 'Organization details updated.');
  } catch (err) {
    next(err);
  }
});

// ---- Branches ----
adminRouter.get('/branches', async (req, res, next) => {
  try {
    const items = await prisma.branch.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { _count: { select: { primaryUsers: true } } },
      orderBy: { code: 'asc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/branches', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      email: z.string().email().optional().or(z.literal('')),
      phone: z.string().optional(),
      addressLine1: z.string().min(2),
      addressLine2: z.string().optional(),
      city: z.string().min(2),
      state: z.string().min(2),
      pinCode: z.string().min(4),
      managerUserId: z.string().uuid().optional().nullable(),
    });
    const body = schema.parse(req.body);
    await assertPlanLimit(req.auth!.organizationId, 'BRANCH');
    const created = await prisma.branch.create({
      data: {
        organizationId: req.auth!.organizationId,
        name: body.name,
        code: body.code.toUpperCase(),
        email: body.email || null,
        phone: body.phone || null,
        addressLine1: body.addressLine1,
        addressLine2: body.addressLine2 || null,
        city: body.city,
        state: body.state,
        pinCode: body.pinCode,
        managerUserId: body.managerUserId || null,
      },
    });
    return sendSuccess(res, created, 'Branch created successfully.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/branches/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      code: z.string().min(2).optional(),
      email: z.string().email().optional().nullable().or(z.literal('')),
      phone: z.string().optional().nullable(),
      addressLine1: z.string().optional(),
      addressLine2: z.string().optional().nullable(),
      city: z.string().optional(),
      state: z.string().optional(),
      pinCode: z.string().optional(),
      managerUserId: z.string().uuid().optional().nullable(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.branch.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: {
        ...body,
        ...(body.code ? { code: body.code.trim().toUpperCase() } : {}),
        ...(body.email === '' ? { email: null } : {}),
      },
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Branch not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Branch updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/branches/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const deps = await prisma.department.count({ where: { branchId: String(req.params.id) } });
    const whs = await prisma.warehouse.count({ where: { branchId: String(req.params.id) } });
    if (deps > 0 || whs > 0) {
      throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'Branch has dependent departments or warehouses and cannot be deleted.');
    }
    await prisma.branch.deleteMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
    });
    return sendSuccess(res, null, 'Branch deleted.');
  } catch (err) {
    next(err);
  }
});

// ---- Departments ----
adminRouter.get('/departments', async (req, res, next) => {
  try {
    const items = await prisma.department.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { branch: { select: { id: true, name: true, code: true } } },
      orderBy: { code: 'asc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/departments', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      branchId: z.string().uuid(),
      managerUserId: z.string().uuid().optional().nullable(),
      description: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const created = await prisma.department.create({
      data: {
        organizationId: req.auth!.organizationId,
        name: body.name,
        code: body.code.toUpperCase(),
        branchId: body.branchId,
        managerUserId: body.managerUserId || null,
        description: body.description || null,
      },
    });
    return sendSuccess(res, created, 'Department created successfully.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/departments/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      code: z.string().min(2).optional(),
      branchId: z.string().uuid().optional(),
      managerUserId: z.string().uuid().optional().nullable(),
      description: z.string().optional().nullable(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.department.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: {
        ...body,
        ...(body.code ? { code: body.code.trim().toUpperCase() } : {}),
      },
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Department not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Department updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/departments/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const orgId = req.auth!.organizationId;
    const [users, budgets, pos, sos] = await Promise.all([
      prisma.user.count({ where: { organizationId: orgId, primaryDepartmentId: id } }),
      prisma.departmentBudget.count({ where: { organizationId: orgId, departmentId: id } }),
      prisma.purchaseOrder.count({ where: { organizationId: orgId, departmentId: id } }),
      prisma.salesOrder.count({ where: { organizationId: orgId, departmentId: id } }),
    ]);
    if (users + budgets + pos + sos > 0) {
      throw new AppError(
        409,
        ERROR_CODES.RECORD_IN_USE,
        'Department is referenced by staff, budgets, or orders and cannot be deleted.'
      );
    }
    const deleted = await prisma.department.deleteMany({
      where: { id, organizationId: orgId },
    });
    if (deleted.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Department not found.');
    return sendSuccess(res, null, 'Department deleted.');
  } catch (err) {
    next(err);
  }
});

// ---- Warehouses ----
adminRouter.get('/warehouses', async (req, res, next) => {
  try {
    const items = await prisma.warehouse.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { branch: { select: { id: true, name: true, code: true } } },
      orderBy: { code: 'asc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/warehouses', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      branchId: z.string().uuid(),
      address: z.string().min(2),
      city: z.string().min(2),
      state: z.string().min(2),
      pinCode: z.string().min(4),
      contactNumber: z.string().optional(),
      description: z.string().optional(),
    });
    const body = schema.parse(req.body);
    await assertPlanLimit(req.auth!.organizationId, 'WAREHOUSE');
    const created = await prisma.warehouse.create({
      data: {
        organizationId: req.auth!.organizationId,
        ...body,
        code: body.code.toUpperCase(),
      },
    });
    return sendSuccess(res, created, 'Warehouse created successfully.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/warehouses/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      code: z.string().min(2).optional(),
      branchId: z.string().uuid().optional(),
      address: z.string().min(2).optional(),
      city: z.string().min(2).optional(),
      state: z.string().min(2).optional(),
      pinCode: z.string().min(4).optional(),
      status: z.nativeEnum(RecordStatus).optional(),
      contactNumber: z.string().optional().nullable(),
      description: z.string().optional().nullable(),
    });
    const body = schema.parse(req.body);
    if (body.status === RecordStatus.INACTIVE || body.status === RecordStatus.ARCHIVED) {
      const stockCount = await prisma.inventoryBalance.count({
        where: { warehouseId: String(req.params.id), onHandQuantity: { gt: 0 } },
      });
      if (stockCount > 0) {
        throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'Cannot deactivate warehouse with unresolved on-hand stock.');
      }
    }
    const updated = await prisma.warehouse.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: {
        ...body,
        ...(body.code ? { code: body.code.trim().toUpperCase() } : {}),
      },
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Warehouse not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Warehouse updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/warehouses/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const orgId = req.auth!.organizationId;
    const [bal, mov, grn, pos, sos, staff] = await Promise.all([
      prisma.inventoryBalance.count({ where: { organizationId: orgId, warehouseId: id } }),
      prisma.stockMovement.count({ where: { organizationId: orgId, warehouseId: id } }),
      prisma.goodsReceipt.count({ where: { organizationId: orgId, warehouseId: id } }),
      prisma.purchaseOrder.count({ where: { organizationId: orgId, warehouseId: id } }),
      prisma.salesOrder.count({ where: { organizationId: orgId, warehouseId: id } }),
      prisma.userWarehouseAccess.count({ where: { warehouseId: id } }),
    ]);
    if (bal + mov + grn + pos + sos + staff > 0) {
      throw new AppError(
        409,
        ERROR_CODES.RECORD_IN_USE,
        'Warehouse has stock, transactions, or assigned operators and cannot be deleted.'
      );
    }
    const deleted = await prisma.warehouse.deleteMany({
      where: { id, organizationId: orgId },
    });
    if (deleted.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Warehouse not found.');
    return sendSuccess(res, null, 'Warehouse deleted.');
  } catch (err) {
    next(err);
  }
});

// ---- Staff Management ----
adminRouter.get('/staff', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const search = String(req.query.search || '').trim();
    const status = req.query.status ? String(req.query.status) : undefined;

    const where = {
      organizationId: req.auth!.organizationId,
      ...(status ? { accountStatus: status as AccountStatus } : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
              { employeeCode: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { employeeCode: 'asc' },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          approvalLimitPaise: true,
          accountStatus: true,
          invitationStatus: true,
          lastLoginAt: true,
          primaryBranch: { select: { id: true, name: true, code: true } },
          primaryDepartment: { select: { id: true, name: true, code: true } },
          branchAccess: { select: { branchId: true } },
          departmentAccess: { select: { departmentId: true } },
          warehouseAccess: { select: { warehouseId: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/staff', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2),
      email: z.string().email(),
      phone: z.string().optional(),
      employeeCode: z.string().min(3).optional().or(z.literal('')),
      role: z.nativeEnum(UserRole),
      primaryBranchId: z.string().uuid(),
      primaryDepartmentId: z.string().uuid(),
      branchIds: z.array(z.string().uuid()).optional().default([]),
      departmentIds: z.array(z.string().uuid()).optional().default([]),
      warehouseIds: z.array(z.string().uuid()).optional().default([]),
      approvalLimitPaise: z.number().int().nonnegative().optional().nullable(),
      sendInvitationEmail: z.boolean().optional().default(true),
    });
    const body = schema.parse(req.body);
    if (!ORG_ASSIGNABLE_ROLES.includes(body.role as (typeof ORG_ASSIGNABLE_ROLES)[number])) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Cannot assign platform-level role inside an organization.');
    }

    const email = body.email.trim().toLowerCase();
    const orgId = req.auth!.organizationId;
    await assertPlanLimit(orgId, 'STAFF');

    const [branch, department] = await Promise.all([
      prisma.branch.findFirst({ where: { id: body.primaryBranchId, organizationId: orgId } }),
      prisma.department.findFirst({ where: { id: body.primaryDepartmentId, organizationId: orgId } }),
    ]);
    if (!branch) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected branch does not belong to this organization.');
    }
    if (!department) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected department does not belong to this organization.');
    }

    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      throw new AppError(409, ERROR_CODES.DUPLICATE_EMAIL, 'Email address is already registered.', {
        email: 'Email address already exists.',
      });
    }

    if (body.employeeCode && body.employeeCode.trim()) {
      const existingCode = await prisma.user.findUnique({
        where: {
          organizationId_employeeCode: {
            organizationId: orgId,
            employeeCode: body.employeeCode.trim().toUpperCase(),
          },
        },
      });
      if (existingCode) {
        throw new AppError(409, ERROR_CODES.DUPLICATE_CODE, 'Employee code already exists.', {
          employeeCode: 'Employee code already exists.',
        });
      }
    }

    const rawToken = generateOpaqueToken(32);
    const user = await prisma.$transaction(async (tx) => {
      const resolvedEmployeeCode =
        body.employeeCode && body.employeeCode.trim()
          ? body.employeeCode.trim().toUpperCase()
          : await nextDocumentNumber(tx, orgId, DOC_PREFIXES.EMPLOYEE);

      const created = await tx.user.create({
        data: {
          organizationId: orgId,
          fullName: body.fullName.trim(),
          email,
          phone: body.phone || null,
          employeeCode: resolvedEmployeeCode,
          role: body.role,
          primaryBranchId: body.primaryBranchId,
          primaryDepartmentId: body.primaryDepartmentId,
          approvalLimitPaise: body.approvalLimitPaise ?? null,
          accountStatus: AccountStatus.ACTIVE,
          invitationStatus: body.sendInvitationEmail ? InvitationStatus.PENDING : InvitationStatus.NOT_SENT,
          branchAccess: {
            create: Array.from(new Set([body.primaryBranchId, ...body.branchIds])).map((branchId) => ({ branchId })),
          },
          departmentAccess: {
            create: Array.from(new Set([body.primaryDepartmentId, ...body.departmentIds])).map((departmentId) => ({ departmentId })),
          },
          warehouseAccess: { create: Array.from(new Set(body.warehouseIds)).map((w) => ({ warehouseId: w })) },
        },
      });

      if (body.sendInvitationEmail) {
        await tx.staffInvitation.create({
          data: {
            userId: created.id,
            tokenHash: sha256Hex(rawToken),
            status: InvitationStatus.PENDING,
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
          },
        });
      }

      await recordAuditEvent(tx, {
        organizationId: orgId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'STAFF_CREATE',
        module: 'STAFF',
        entityType: 'User',
        entityId: created.id,
        entityReference: created.employeeCode,
        newValues: { fullName: created.fullName, email: created.email, role: created.role },
        requestId: res.locals.requestId as string,
      });

      return created;
    });

    let invitationDelivery: { status: string; error?: string } = { status: user.invitationStatus };
    if (body.sendInvitationEmail) {
      const link = `${env.APP_URL}/activate-account?token=${rawToken}`;
      const emailResult = await sendTransactionalEmail({
        organizationId: orgId,
        eventType: 'STAFF_INVITATION',
        recipient: user.email,
        templateName: 'staff_invitation',
        subject: 'Activate Your EnterpriseX Account',
        htmlContent: `<p>Welcome ${user.fullName},</p><p>Please activate your EnterpriseX account <a href="${link}">here</a>.</p>`,
        relatedRecordId: user.id,
      });

      if (emailResult.status === 'FAILED') {
        await prisma.user.update({
          where: { id: user.id },
          data: { invitationStatus: InvitationStatus.FAILED },
        });
        invitationDelivery = { status: 'FAILED', error: emailResult.error };
      } else {
        invitationDelivery = { status: 'PENDING' };
      }
    }

    return sendSuccess(
      res,
      { ...user, invitationDelivery },
      invitationDelivery.status === 'FAILED'
        ? 'Staff created, but invitation delivery failed. You can retry.'
        : 'Staff member created successfully.',
      201
    );
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/staff/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).optional(),
      phone: z.string().optional().nullable(),
      role: z.nativeEnum(UserRole).optional(),
      primaryBranchId: z.string().uuid().optional(),
      primaryDepartmentId: z.string().uuid().optional(),
      branchIds: z.array(z.string().uuid()).optional(),
      departmentIds: z.array(z.string().uuid()).optional(),
      warehouseIds: z.array(z.string().uuid()).optional(),
      approvalLimitPaise: z.number().int().nonnegative().optional().nullable(),
    });
    const body = schema.parse(req.body);
    const orgId = req.auth!.organizationId;
    const staffId = String(req.params.id);

    if (body.role && !ORG_ASSIGNABLE_ROLES.includes(body.role as (typeof ORG_ASSIGNABLE_ROLES)[number])) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Cannot assign platform-level role inside an organization.');
    }

    const existing = await prisma.user.findFirst({ where: { id: staffId, organizationId: orgId } });
    if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Staff member not found.');

    if (existing.role === UserRole.ERP_ADMIN && body.role && body.role !== UserRole.ERP_ADMIN) {
      const activeAdmins = await prisma.user.count({
        where: { organizationId: orgId, role: UserRole.ERP_ADMIN, accountStatus: AccountStatus.ACTIVE },
      });
      if (activeAdmins <= 1) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Cannot change the role of the last active organization administrator.');
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: staffId },
        data: {
          ...(body.fullName !== undefined ? { fullName: body.fullName.trim() } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.role !== undefined ? { role: body.role } : {}),
          ...(body.primaryBranchId !== undefined ? { primaryBranchId: body.primaryBranchId } : {}),
          ...(body.primaryDepartmentId !== undefined ? { primaryDepartmentId: body.primaryDepartmentId } : {}),
          ...(body.approvalLimitPaise !== undefined ? { approvalLimitPaise: body.approvalLimitPaise } : {}),
        },
      });

      const resolvedPrimaryBranch = body.primaryBranchId ?? existing.primaryBranchId;
      if (body.branchIds !== undefined || body.primaryBranchId !== undefined) {
        const nextBranches = Array.from(
          new Set([...(resolvedPrimaryBranch ? [resolvedPrimaryBranch] : []), ...(body.branchIds ?? [])])
        );
        if (nextBranches.length > 0) {
          await tx.userBranchAccess.deleteMany({ where: { userId: staffId } });
          await tx.userBranchAccess.createMany({
            data: nextBranches.map((branchId) => ({ userId: staffId, branchId })),
          });
        }
      }

      const resolvedPrimaryDept = body.primaryDepartmentId ?? existing.primaryDepartmentId;
      if (body.departmentIds !== undefined || body.primaryDepartmentId !== undefined) {
        const nextDepts = Array.from(
          new Set([...(resolvedPrimaryDept ? [resolvedPrimaryDept] : []), ...(body.departmentIds ?? [])])
        );
        if (nextDepts.length > 0) {
          await tx.userDepartmentAccess.deleteMany({ where: { userId: staffId } });
          await tx.userDepartmentAccess.createMany({
            data: nextDepts.map((departmentId) => ({ userId: staffId, departmentId })),
          });
        }
      }

      if (body.warehouseIds !== undefined) {
        await tx.userWarehouseAccess.deleteMany({ where: { userId: staffId } });
        if (body.warehouseIds.length > 0) {
          await tx.userWarehouseAccess.createMany({
            data: Array.from(new Set(body.warehouseIds)).map((warehouseId) => ({ userId: staffId, warehouseId })),
          });
        }
      }

      if (body.role !== undefined || body.branchIds !== undefined || body.departmentIds !== undefined || body.warehouseIds !== undefined) {
        await tx.refreshSession.updateMany({
          where: { userId: staffId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await recordAuditEvent(tx, {
        organizationId: orgId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'STAFF_UPDATE',
        module: 'STAFF',
        entityType: 'User',
        entityId: staffId,
        entityReference: existing.employeeCode,
        newValues: { role: body.role ?? existing.role, approvalLimitPaise: body.approvalLimitPaise ?? existing.approvalLimitPaise },
        requestId: res.locals.requestId as string,
      });
    });

    return sendSuccess(res, { id: staffId }, 'Staff record updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/staff/:id/resend-invitation', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const staff = await prisma.user.findFirst({ where: { id: String(req.params.id), organizationId: orgId } });
    if (!staff) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Staff member not found.');
    if (staff.invitationStatus === InvitationStatus.ACCEPTED) {
      throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Staff member has already activated their account.');
    }

    const rawToken = generateOpaqueToken(32);
    await prisma.$transaction(async (tx) => {
      await tx.staffInvitation.updateMany({
        where: { userId: staff.id, status: InvitationStatus.PENDING },
        data: { status: InvitationStatus.REVOKED },
      });
      await tx.staffInvitation.create({
        data: {
          userId: staff.id,
          tokenHash: sha256Hex(rawToken),
          status: InvitationStatus.PENDING,
          expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        },
      });
      await tx.user.update({
        where: { id: staff.id },
        data: { invitationStatus: InvitationStatus.PENDING },
      });
    });

    const link = `${env.APP_URL}/activate-account?token=${rawToken}`;
    const emailResult = await sendTransactionalEmail({
      organizationId: orgId,
      eventType: 'STAFF_INVITATION',
      recipient: staff.email,
      templateName: 'staff_invitation',
      subject: 'Activate Your EnterpriseX Account',
      htmlContent: `<p>Welcome ${staff.fullName},</p><p>Please activate your EnterpriseX account <a href="${link}">here</a>.</p>`,
      relatedRecordId: staff.id,
    });
    if (emailResult.status === 'FAILED') {
      await prisma.user.update({ where: { id: staff.id }, data: { invitationStatus: InvitationStatus.FAILED } });
    }
    return sendSuccess(res, { status: emailResult.status }, emailResult.status === 'FAILED' ? 'Invitation delivery failed. You can retry.' : 'Invitation sent successfully.');
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/staff/:id/revoke-invitation', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const staff = await prisma.user.findFirst({ where: { id: String(req.params.id), organizationId: req.auth!.organizationId } });
    if (!staff) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Staff member not found.');
    await prisma.$transaction(async (tx) => {
      await tx.staffInvitation.updateMany({
        where: { userId: staff.id, status: InvitationStatus.PENDING },
        data: { status: InvitationStatus.REVOKED },
      });
      await tx.user.update({
        where: { id: staff.id },
        data: { invitationStatus: InvitationStatus.REVOKED },
      });
    });
    return sendSuccess(res, null, 'Invitation revoked.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/staff/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const staffId = String(req.params.id);
    const staff = await prisma.user.findFirst({ where: { id: staffId, organizationId: orgId } });
    if (!staff) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Staff member not found.');
    if (staff.role === UserRole.ERP_ADMIN) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Organization administrators cannot be deleted.');
    }
    const [audits, prs, pos, sos, journals] = await Promise.all([
      prisma.auditEvent.count({ where: { organizationId: orgId, actorUserId: staffId } }),
      prisma.purchaseRequisition.count({ where: { organizationId: orgId, requestedByUserId: staffId } }),
      prisma.purchaseOrder.count({ where: { organizationId: orgId, createdByUserId: staffId } }),
      prisma.salesOrder.count({ where: { organizationId: orgId, salesRepUserId: staffId } }),
      prisma.journalEntry.count({ where: { organizationId: orgId, createdByUserId: staffId } }),
    ]);
    if (audits + prs + pos + sos + journals > 0) {
      throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'Staff member has transaction or audit history and cannot be deleted. Deactivate instead.');
    }
    await prisma.user.delete({ where: { id: staffId } });
    return sendSuccess(res, null, 'Staff member deleted.');
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/staff/:id/deactivate', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const target = await prisma.user.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
    });
    if (!target) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Staff member not found.');

    if (target.role === UserRole.ERP_ADMIN) {
      const activeAdmins = await prisma.user.count({
        where: {
          organizationId: req.auth!.organizationId,
          role: UserRole.ERP_ADMIN,
          accountStatus: AccountStatus.ACTIVE,
        },
      });
      if (activeAdmins <= 1) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Cannot deactivate the last active organization administrator.');
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: { accountStatus: AccountStatus.INACTIVE },
      });
      await tx.refreshSession.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    return sendSuccess(res, { id: target.id }, 'Staff account deactivated and active sessions revoked.');
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/staff/:id/activate', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    await prisma.user.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: { accountStatus: AccountStatus.ACTIVE },
    });
    return sendSuccess(res, { id: String(req.params.id) }, 'Staff account activated.');
  } catch (err) {
    next(err);
  }
});

// ---- Categories, Units, Tax Rates ----
adminRouter.get('/categories', async (req, res, next) => {
  try {
    const items = await prisma.productCategory.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { code: 'asc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/categories', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      parentCategoryId: z.string().uuid().optional().nullable(),
      description: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const created = await prisma.productCategory.create({
      data: {
        organizationId: req.auth!.organizationId,
        name: body.name,
        code: body.code.toUpperCase(),
        parentCategoryId: body.parentCategoryId || null,
        description: body.description || null,
      },
    });
    return sendSuccess(res, created, 'Category created.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/categories/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      code: z.string().min(2).optional(),
      description: z.string().optional().nullable(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.productCategory.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: { ...body, ...(body.code ? { code: body.code.trim().toUpperCase() } : {}) },
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Category not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Category updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/categories/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const orgId = req.auth!.organizationId;
    const prodCount = await prisma.product.count({ where: { organizationId: orgId, categoryId: id } });
    if (prodCount > 0) {
      throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'Category is referenced by existing products and cannot be deleted.');
    }
    const deleted = await prisma.productCategory.deleteMany({ where: { id, organizationId: orgId } });
    if (deleted.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Category not found.');
    return sendSuccess(res, null, 'Category deleted.');
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/units', async (req, res, next) => {
  try {
    const items = await prisma.unitOfMeasure.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { symbol: 'asc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/units', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      symbol: z.string().min(1).max(10),
      description: z.string().optional(),
      allowsFractionalQuantity: z.boolean().default(false),
    });
    const body = schema.parse(req.body);
    const created = await prisma.unitOfMeasure.create({
      data: {
        organizationId: req.auth!.organizationId,
        ...body,
        symbol: body.symbol.toUpperCase(),
      },
    });
    return sendSuccess(res, created, 'Unit of measure created.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/units/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      description: z.string().optional().nullable(),
      allowsFractionalQuantity: z.boolean().optional(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.unitOfMeasure.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: body,
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Unit not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Unit of measure updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/units/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const orgId = req.auth!.organizationId;
    const prodCount = await prisma.product.count({ where: { organizationId: orgId, unitId: id } });
    if (prodCount > 0) {
      throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'Unit is referenced by products and cannot be deleted.');
    }
    const deleted = await prisma.unitOfMeasure.deleteMany({ where: { id, organizationId: orgId } });
    if (deleted.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Unit not found.');
    return sendSuccess(res, null, 'Unit of measure deleted.');
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/tax-rates', async (req, res, next) => {
  try {
    const items = await prisma.taxRate.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { percentage: 'asc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/tax-rates', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      percentage: z.number().min(0).max(100),
      taxType: z.string().default('GST'),
    });
    const body = schema.parse(req.body);
    const created = await prisma.taxRate.create({
      data: {
        organizationId: req.auth!.organizationId,
        ...body,
        code: body.code.toUpperCase(),
      },
    });
    return sendSuccess(res, created, 'Tax rate created.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/tax-rates/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      percentage: z.number().min(0).max(100).optional(),
      taxType: z.string().optional(),
      effectiveFrom: z.string().optional().nullable(),
      effectiveTo: z.string().optional().nullable(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.taxRate.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.percentage !== undefined ? { percentage: body.percentage } : {}),
        ...(body.taxType !== undefined ? { taxType: body.taxType } : {}),
        ...(body.effectiveFrom !== undefined ? { effectiveFrom: body.effectiveFrom ? new Date(body.effectiveFrom) : undefined } : {}),
        ...(body.effectiveTo !== undefined ? { effectiveTo: body.effectiveTo ? new Date(body.effectiveTo) : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Tax rate not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Tax rate updated.');
  } catch (err) {
    next(err);
  }
});

// ---- Approval Rules ----
adminRouter.get('/approval-rules', async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [rules, branches, departments, users] = await Promise.all([
      prisma.approvalRule.findMany({
        where: { organizationId: orgId },
        include: { steps: { orderBy: { sequence: 'asc' } } },
        orderBy: [{ transactionType: 'asc' }, { minAmountPaise: 'asc' }],
      }),
      prisma.branch.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, code: true } }),
      prisma.department.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, code: true } }),
      prisma.user.findMany({
        where: { organizationId: orgId },
        select: { id: true, fullName: true, email: true, role: true, accountStatus: true, approvalLimitPaise: true },
      }),
    ]);

    const branchMap = new Map(branches.map((b) => [b.id, b]));
    const deptMap = new Map(departments.map((d) => [d.id, d]));
    const userMap = new Map(users.map((u) => [u.id, u]));

    const enriched = rules.map((r) => ({
      ...r,
      branch: r.branchId ? branchMap.get(r.branchId) ?? null : null,
      department: r.departmentId ? deptMap.get(r.departmentId) ?? null : null,
      steps: r.steps.map((s) => ({
        ...s,
        specificUser: s.specificUserId ? userMap.get(s.specificUserId) ?? null : null,
      })),
    }));

    return sendSuccess(res, enriched);
  } catch (err) {
    next(err);
  }
});

async function validateApprovalRuleConfig(params: {
  orgId: string;
  ruleId?: string;
  transactionType: ApprovalTransactionType;
  branchId: string | null;
  departmentId: string | null;
  minAmountPaise: number;
  maxAmountPaise: number | null;
  approverRole: UserRole;
  specificUserId: string | null;
  requiredApprovals: number;
  isActive: boolean;
}) {
  if (!ORG_ASSIGNABLE_ROLES.includes(params.approverRole as (typeof ORG_ASSIGNABLE_ROLES)[number])) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Cannot configure platform-level role in approval rules.');
  }
  if (params.maxAmountPaise !== null && params.maxAmountPaise < params.minAmountPaise) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Maximum amount must be greater than or equal to minimum amount.');
  }
  if (params.specificUserId) {
    const specific = await prisma.user.findFirst({
      where: { id: params.specificUserId, organizationId: params.orgId, accountStatus: AccountStatus.ACTIVE },
    });
    if (!specific) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Selected specific approver must be an active user in this organization.');
    }
    if (params.requiredApprovals > 1) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Required approval count cannot exceed 1 when targeting a single specific approver.');
    }
  }
  if (params.isActive) {
    const candidates = await prisma.user.count({
      where: {
        organizationId: params.orgId,
        ...(params.specificUserId ? { id: params.specificUserId } : { role: params.approverRole }),
        accountStatus: AccountStatus.ACTIVE,
      },
    });
    if (candidates < params.requiredApprovals) {
      throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, `Required approval count (${params.requiredApprovals}) exceeds eligible active approvers (${candidates}).`);
    }
    const existingActive = await prisma.approvalRule.findMany({
      where: {
        organizationId: params.orgId,
        transactionType: params.transactionType,
        isActive: true,
        branchId: params.branchId,
        departmentId: params.departmentId,
        ...(params.ruleId ? { id: { not: params.ruleId } } : {}),
      },
    });
    for (const r of existingActive) {
      const rMax = r.maxAmountPaise ?? Number.MAX_SAFE_INTEGER;
      const pMax = params.maxAmountPaise ?? Number.MAX_SAFE_INTEGER;
      if (params.minAmountPaise <= rMax && r.minAmountPaise <= pMax) {
        throw new AppError(409, ERROR_CODES.CONFLICT, `Overlapping active approval rule "${r.name}" already covers this scope and amount range.`);
      }
    }
  }
}

adminRouter.post('/approval-rules', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      transactionType: z.nativeEnum(ApprovalTransactionType),
      branchId: z.string().uuid().optional().nullable(),
      departmentId: z.string().uuid().optional().nullable(),
      minAmountPaise: z.number().int().min(0).default(0),
      maxAmountPaise: z.number().int().positive().optional().nullable(),
      approverRole: z.nativeEnum(UserRole),
      specificUserId: z.string().uuid().optional().nullable(),
      requiredApprovals: z.number().int().min(1).max(5).default(1),
      isActive: z.boolean().default(true),
      description: z.string().optional().nullable(),
    });
    const body = schema.parse(req.body);
    const orgId = req.auth!.organizationId;

    await validateApprovalRuleConfig({
      orgId,
      transactionType: body.transactionType,
      branchId: body.branchId ?? null,
      departmentId: body.departmentId ?? null,
      minAmountPaise: body.minAmountPaise,
      maxAmountPaise: body.maxAmountPaise ?? null,
      approverRole: body.approverRole,
      specificUserId: body.specificUserId ?? null,
      requiredApprovals: body.requiredApprovals,
      isActive: body.isActive,
    });

    const rule = await prisma.approvalRule.create({
      data: {
        organizationId: orgId,
        name: body.name.trim(),
        transactionType: body.transactionType,
        branchId: body.branchId ?? null,
        departmentId: body.departmentId ?? null,
        minAmountPaise: body.minAmountPaise,
        maxAmountPaise: body.maxAmountPaise ?? null,
        isActive: body.isActive,
        description: body.description || null,
        steps: {
          create: [
            {
              sequence: 1,
              approverRole: body.approverRole,
              specificUserId: body.specificUserId ?? null,
              requiredApprovals: body.requiredApprovals,
            },
          ],
        },
      },
      include: { steps: true },
    });
    return sendSuccess(res, rule, 'Approval rule created.', 201);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/approval-rules/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      branchId: z.string().uuid().optional().nullable(),
      departmentId: z.string().uuid().optional().nullable(),
      minAmountPaise: z.number().int().min(0).optional(),
      maxAmountPaise: z.number().int().positive().optional().nullable(),
      approverRole: z.nativeEnum(UserRole).optional(),
      specificUserId: z.string().uuid().optional().nullable(),
      requiredApprovals: z.number().int().min(1).max(5).optional(),
      isActive: z.boolean().optional(),
      description: z.string().optional().nullable(),
    });
    const body = schema.parse(req.body);
    const orgId = req.auth!.organizationId;
    const id = String(req.params.id);

    const existing = await prisma.approvalRule.findFirst({
      where: { id, organizationId: orgId },
      include: { steps: { orderBy: { sequence: 'asc' } } },
    });
    if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Approval rule not found.');

    const firstStep = existing.steps[0];
    const nextConfig = {
      orgId,
      ruleId: id,
      transactionType: existing.transactionType,
      branchId: body.branchId !== undefined ? body.branchId : existing.branchId,
      departmentId: body.departmentId !== undefined ? body.departmentId : existing.departmentId,
      minAmountPaise: body.minAmountPaise ?? existing.minAmountPaise,
      maxAmountPaise: body.maxAmountPaise !== undefined ? body.maxAmountPaise : existing.maxAmountPaise,
      approverRole: body.approverRole ?? firstStep?.approverRole ?? UserRole.DEPARTMENT_MANAGER,
      specificUserId: body.specificUserId !== undefined ? body.specificUserId : (firstStep?.specificUserId ?? null),
      requiredApprovals: body.requiredApprovals ?? firstStep?.requiredApprovals ?? 1,
      isActive: body.isActive ?? existing.isActive,
    };

    await validateApprovalRuleConfig(nextConfig);

    const updated = await prisma.$transaction(async (tx) => {
      const rule = await tx.approvalRule.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          branchId: nextConfig.branchId,
          departmentId: nextConfig.departmentId,
          minAmountPaise: nextConfig.minAmountPaise,
          maxAmountPaise: nextConfig.maxAmountPaise,
          isActive: nextConfig.isActive,
          ...(body.description !== undefined ? { description: body.description } : {}),
        },
      });
      if (firstStep) {
        await tx.approvalRuleStep.update({
          where: { id: firstStep.id },
          data: {
            approverRole: nextConfig.approverRole,
            specificUserId: nextConfig.specificUserId,
            requiredApprovals: nextConfig.requiredApprovals,
          },
        });
      }
      await recordAuditEvent(tx, {
        organizationId: orgId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'APPROVAL_RULE_UPDATE',
        module: 'APPROVALS',
        entityType: 'ApprovalRule',
        entityId: id,
        entityReference: rule.name,
        requestId: res.locals.requestId as string,
      });
      return tx.approvalRule.findUnique({ where: { id }, include: { steps: true } });
    });

    return sendSuccess(res, updated, 'Approval rule updated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/approval-rules/:id/activate', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const id = String(req.params.id);
    const existing = await prisma.approvalRule.findFirst({
      where: { id, organizationId: orgId },
      include: { steps: { orderBy: { sequence: 'asc' } } },
    });
    if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Approval rule not found.');
    const step = existing.steps[0];
    await validateApprovalRuleConfig({
      orgId,
      ruleId: id,
      transactionType: existing.transactionType,
      branchId: existing.branchId,
      departmentId: existing.departmentId,
      minAmountPaise: existing.minAmountPaise,
      maxAmountPaise: existing.maxAmountPaise,
      approverRole: step?.approverRole ?? UserRole.DEPARTMENT_MANAGER,
      specificUserId: step?.specificUserId ?? null,
      requiredApprovals: step?.requiredApprovals ?? 1,
      isActive: true,
    });
    const updated = await prisma.approvalRule.update({ where: { id }, data: { isActive: true } });
    return sendSuccess(res, updated, 'Approval rule activated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/approval-rules/:id/deactivate', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const updated = await prisma.approvalRule.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: { isActive: false },
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Approval rule not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Approval rule deactivated.');
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/approval-rules/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const id = String(req.params.id);
    const existing = await prisma.approvalRule.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Approval rule not found.');
    if (existing.isActive) {
      throw new AppError(409, ERROR_CODES.CONFLICT, 'Deactivate the approval rule before deleting it.');
    }
    await prisma.approvalRule.delete({ where: { id } });
    return sendSuccess(res, null, 'Approval rule deleted.');
  } catch (err) {
    next(err);
  }
});

// ---- Permissions Matrix ----
adminRouter.get('/permissions', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const perms = await prisma.rolePermission.findMany({
      where: { organizationId: req.auth!.organizationId },
    });
    return sendSuccess(res, perms);
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/permissions', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      role: z.nativeEnum(UserRole),
      module: z.string().min(2),
      operation: z.string().min(2),
      allowed: z.boolean(),
    });
    const body = schema.parse(req.body);
    if (body.role === UserRole.ERP_ADMIN && body.module === 'Staff' && !body.allowed) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Essential administrative permissions cannot be removed.');
    }
    const perm = await prisma.rolePermission.upsert({
      where: {
        organizationId_role_module_operation: {
          organizationId: req.auth!.organizationId,
          role: body.role,
          module: body.module,
          operation: body.operation,
        },
      },
      update: { allowed: body.allowed, updatedBy: req.auth!.userId },
      create: {
        organizationId: req.auth!.organizationId,
        role: body.role,
        module: body.module,
        operation: body.operation,
        allowed: body.allowed,
        updatedBy: req.auth!.userId,
      },
    });
    return sendSuccess(res, perm, 'Permission updated.');
  } catch (err) {
    next(err);
  }
});

// ---- Audit Trail ----
adminRouter.get('/audit', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const moduleFilter = req.query.module ? String(req.query.module) : undefined;
    const where = {
      organizationId: req.auth!.organizationId,
      ...(moduleFilter ? { module: moduleFilter } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.auditEvent.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.auditEvent.count({ where }),
    ]);
    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

// ---- Integrations & Vendor Mock ----
adminRouter.get('/integrations', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const [redisOk, pythonOk, recentEvents, emailLogs] = await Promise.all([
      isRedisHealthy(),
      isPythonServiceHealthy(),
      prisma.integrationEvent.findMany({
        where: { organizationId: req.auth!.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.emailDeliveryLog.findMany({
        where: { organizationId: req.auth!.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    return sendSuccess(res, {
      cards: [
        { name: 'PostgreSQL', status: 'CONNECTED', configured: true },
        {
          name: 'Supabase Storage',
          status: isSupabaseStorageConfigured() ? 'CONFIGURED' : 'NOT_CONFIGURED',
          configured: isSupabaseStorageConfigured(),
        },
        { name: 'Redis', status: redisOk ? 'CONNECTED' : 'UNAVAILABLE', configured: Boolean(env.REDIS_URL) },
        { name: 'Python Service', status: pythonOk ? 'CONNECTED' : 'UNAVAILABLE', configured: true },
        {
          name: 'Brevo Email',
          status: env.BREVO_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED',
          configured: Boolean(env.BREVO_API_KEY),
        },
        {
          name: 'Razorpay Test',
          status: isRazorpayConfigured() ? 'CONFIGURED_TEST' : 'NOT_CONFIGURED',
          configured: isRazorpayConfigured(),
        },
        { name: 'Vendor API Mock', status: 'SANDBOX_ACTIVE', configured: true },
        {
          name: 'AI Provider',
          status: env.AI_ENABLED ? env.AI_PROVIDER.toUpperCase() : 'DISABLED',
          configured: env.AI_ENABLED,
        },
      ],
      recentEvents,
      emailLogs,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/integrations/vendor-mock/catalog', async (req, res, next) => {
  try {
    const data = await fetchVendorMockCatalog(
      req.query.simulate ? String(req.query.simulate) : undefined
    );
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/integrations/vendor-mock/availability/:sku', async (req, res, next) => {
  try {
    const data = await fetchVendorMockAvailability(String(req.params.sku));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/integrations/vendor-mock/orders', async (req, res, next) => {
  try {
    const { poNumber, vendorCode } = z
      .object({ poNumber: z.string(), vendorCode: z.string() })
      .parse(req.body);
    const data = await submitVendorMockPurchaseOrder({
      organizationId: req.auth!.organizationId,
      poNumber,
      vendorCode,
      requestId: res.locals.requestId as string,
    });
    return sendSuccess(res, data, 'Submitted to Vendor API Mock.');
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/integrations/vendor-mock/orders/:poNumber', async (req, res, next) => {
  try {
    const data = await getVendorMockOrderStatus(req.auth!.organizationId, String(req.params.poNumber));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});

// ---- System Operations & Consistency Checks ----
adminRouter.get('/system', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [pendingOutbox, failedOutbox, failedJobs, incidents, redisOk, pythonOk] = await Promise.all([
      prisma.outboxEvent.count({ where: { organizationId: orgId, status: 'PENDING' } }),
      prisma.outboxEvent.count({ where: { organizationId: orgId, status: 'FAILED' } }),
      prisma.jobExecution.findMany({ where: { status: 'FAILED' }, take: 20 }),
      prisma.incidentRecord.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      isRedisHealthy(),
      isPythonServiceHealthy(),
    ]);

    return sendSuccess(res, {
      health: {
        database: 'HEALTHY',
        redis: redisOk ? 'HEALTHY' : 'DEGRADED',
        python: pythonOk ? 'HEALTHY' : 'UNAVAILABLE',
        storage: isSupabaseStorageConfigured() ? 'CONFIGURED' : 'NOT_CONFIGURED',
        email: env.BREVO_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED',
        ai: env.AI_ENABLED ? env.AI_PROVIDER : 'DISABLED',
      },
      outbox: { pending: pendingOutbox, failed: failedOutbox },
      failedJobs,
      incidents,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/system/consistency-check', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [journals, balances, pendingOutbox] = await Promise.all([
      prisma.journalEntry.findMany({
        where: { organizationId: orgId, status: 'POSTED' },
        select: { id: true, journalNumber: true, totalDebitPaise: true, totalCreditPaise: true },
      }),
      prisma.inventoryBalance.findMany({
        where: { organizationId: orgId },
        select: { id: true, onHandQuantity: true, reservedQuantity: true },
      }),
      prisma.outboxEvent.count({ where: { organizationId: orgId, status: 'PENDING' } }),
    ]);

    const unbalancedJournals = journals.filter((j) => j.totalDebitPaise !== j.totalCreditPaise);
    const negativeBalances = balances.filter((b) => Number(b.onHandQuantity) < 0);
    const invalidReservations = balances.filter(
      (b) => Number(b.reservedQuantity) > Number(b.onHandQuantity)
    );

    return sendSuccess(res, {
      checkedAt: new Date().toISOString(),
      status:
        unbalancedJournals.length === 0 &&
        negativeBalances.length === 0 &&
        invalidReservations.length === 0
          ? 'CONSISTENT'
          : 'ISSUES_FOUND',
      checks: {
        unbalancedJournals: unbalancedJournals.length,
        negativeInventory: negativeBalances.length,
        reservedExceedsOnHand: invalidReservations.length,
        pendingOutboxEvents: pendingOutbox,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---- Onboarding Checklist (Derived from actual DB counts) ----
adminRouter.get('/onboarding-checklist', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [
      org,
      branchCount,
      departmentCount,
      warehouseCount,
      managerCount,
      procurementCount,
      warehouseOpCount,
      salesCount,
      financeCount,
      activeApprovalRuleCount,
      categoryCount,
      productCount,
      vendorCount,
      customerCount,
      budgetCount,
      postedJournalCount,
      dismissedAudit,
    ] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId } }),
      prisma.branch.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.department.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.warehouse.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.user.count({ where: { organizationId: orgId, role: UserRole.DEPARTMENT_MANAGER } }),
      prisma.user.count({ where: { organizationId: orgId, role: UserRole.PROCUREMENT_OFFICER } }),
      prisma.user.count({ where: { organizationId: orgId, role: UserRole.WAREHOUSE_OPERATOR } }),
      prisma.user.count({ where: { organizationId: orgId, role: UserRole.SALES_USER } }),
      prisma.user.count({ where: { organizationId: orgId, role: UserRole.FINANCE_OFFICER } }),
      prisma.approvalRule.count({ where: { organizationId: orgId, isActive: true } }),
      prisma.productCategory.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.product.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.vendor.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.customer.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.departmentBudget.count({ where: { organizationId: orgId } }),
      prisma.journalEntry.count({ where: { organizationId: orgId, status: 'POSTED' } }),
      prisma.auditEvent.findFirst({
        where: { organizationId: orgId, action: 'ONBOARDING_CHECKLIST_DISMISSED' },
      }),
    ]);

    const profileCompleted = Boolean(org?.name && org?.email && org?.phone && org?.addressLine1 && org?.city);
    const tasks = [
      { key: 'company_profile', label: 'Complete Company Profile', route: '/admin/organization', completed: profileCompleted },
      { key: 'first_branch', label: 'Create First Branch', route: '/admin/branches', completed: branchCount > 0 },
      { key: 'departments', label: 'Create Departments', route: '/admin/departments', completed: departmentCount > 0, hint: branchCount === 0 ? 'Create a branch first.' : undefined },
      { key: 'first_warehouse', label: 'Create First Warehouse', route: '/admin/warehouses', completed: warehouseCount > 0, hint: branchCount === 0 ? 'Create a branch first.' : undefined },
      { key: 'invite_manager', label: 'Invite Department Manager', route: '/admin/staff', completed: managerCount > 0, hint: departmentCount === 0 ? 'Create a department before assigning a manager.' : undefined },
      { key: 'invite_procurement', label: 'Invite Procurement Officer', route: '/admin/staff', completed: procurementCount > 0 },
      { key: 'invite_warehouse', label: 'Invite Warehouse Operator', route: '/admin/staff', completed: warehouseOpCount > 0, hint: warehouseCount === 0 ? 'Create a warehouse before assigning a Warehouse Operator.' : undefined },
      { key: 'invite_sales', label: 'Invite Sales User', route: '/admin/staff', completed: salesCount > 0 },
      { key: 'invite_finance', label: 'Invite Finance Officer', route: '/admin/staff', completed: financeCount > 0 },
      { key: 'approval_rules', label: 'Configure Approval Rules', route: '/admin/approval-rules', completed: activeApprovalRuleCount > 0, hint: managerCount === 0 ? 'Create an eligible Department Manager and configure approval rules before submitting orders.' : undefined },
      { key: 'categories', label: 'Configure Product Categories', route: '/admin/categories', completed: categoryCount > 0 },
      { key: 'products', label: 'Create Products', route: '/inventory/products', completed: productCount > 0 },
      { key: 'vendors', label: 'Create Vendors', route: '/procurement/vendors', completed: vendorCount > 0 },
      { key: 'customers', label: 'Create Customers', route: '/sales/customers', completed: customerCount > 0 },
      { key: 'department_budget', label: 'Configure Department Budget', route: '/management/budgets', completed: budgetCount > 0 },
      { key: 'opening_balances', label: 'Configure Opening Financial Balances', route: '/finance/journals', completed: postedJournalCount > 0 },
    ];

    const completedCount = tasks.filter((t) => t.completed).length;
    return sendSuccess(res, {
      dismissed: Boolean(dismissedAudit),
      completedCount,
      totalCount: tasks.length,
      remainingCount: tasks.length - completedCount,
      tasks,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/onboarding-checklist/dismiss', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    await prisma.$transaction(async (tx) => {
      await recordAuditEvent(tx, {
        organizationId: req.auth!.organizationId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'ONBOARDING_CHECKLIST_DISMISSED',
        module: 'ADMIN',
        entityType: 'Organization',
        entityId: req.auth!.organizationId,
        requestId: res.locals.requestId as string,
      });
    });
    return sendSuccess(res, { dismissed: true }, 'Setup checklist dismissed.');
  } catch (err) {
    next(err);
  }
});

// ---- Organization Subscription (Read-Only for ERP_ADMIN) ----
adminRouter.get('/subscription', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const [subscription, activeStaff, activeBranches, activeWarehouses, activeProducts, invoices] = await Promise.all([
      prisma.companySubscription.findFirst({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        include: { plan: true },
      }),
      prisma.user.count({ where: { organizationId: orgId, accountStatus: AccountStatus.ACTIVE } }),
      prisma.branch.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.warehouse.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.product.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.platformBillingInvoice.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    return sendSuccess(res, {
      subscription,
      usage: {
        activeStaff,
        activeBranches,
        activeWarehouses,
        activeProducts,
      },
      invoices,
    });
  } catch (err) {
    next(err);
  }
});
