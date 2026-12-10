import { Router } from 'express';
import { z } from 'zod';
import {
  AccountStatus,
  ApprovalTransactionType,
  InvitationStatus,
  RecordStatus,
  UserRole,
} from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { generateOpaqueToken, sha256Hex } from '../../utils/crypto';
import { recordAuditEvent } from '../../utils/audit';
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
adminRouter.use(authenticate);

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
      email: z.string().email().optional().nullable(),
      phone: z.string().optional().nullable(),
      addressLine1: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      pinCode: z.string().optional(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.branch.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: body,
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
      description: z.string().optional().nullable(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.department.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: body,
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Department not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Department updated.');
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
      status: z.nativeEnum(RecordStatus).optional(),
      contactNumber: z.string().optional().nullable(),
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
    await prisma.warehouse.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: body,
    });
    return sendSuccess(res, { id: String(req.params.id) }, 'Warehouse updated.');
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
      employeeCode: z.string().min(3),
      role: z.nativeEnum(UserRole),
      primaryBranchId: z.string().uuid(),
      primaryDepartmentId: z.string().uuid(),
      warehouseIds: z.array(z.string().uuid()).optional().default([]),
      approvalLimitPaise: z.number().int().nonnegative().optional().nullable(),
      sendInvitationEmail: z.boolean().optional().default(true),
    });
    const body = schema.parse(req.body);
    const email = body.email.trim().toLowerCase();
    const orgId = req.auth!.organizationId;

    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      throw new AppError(409, ERROR_CODES.DUPLICATE_EMAIL, 'Email address is already registered.', {
        email: 'Email address already exists.',
      });
    }

    const existingCode = await prisma.user.findUnique({
      where: { organizationId_employeeCode: { organizationId: orgId, employeeCode: body.employeeCode } },
    });
    if (existingCode) {
      throw new AppError(409, ERROR_CODES.DUPLICATE_CODE, 'Employee code already exists.', {
        employeeCode: 'Employee code already exists.',
      });
    }

    const rawToken = generateOpaqueToken(32);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          organizationId: orgId,
          fullName: body.fullName.trim(),
          email,
          phone: body.phone || null,
          employeeCode: body.employeeCode.trim().toUpperCase(),
          role: body.role,
          primaryBranchId: body.primaryBranchId,
          primaryDepartmentId: body.primaryDepartmentId,
          approvalLimitPaise: body.approvalLimitPaise ?? null,
          accountStatus: AccountStatus.ACTIVE,
          invitationStatus: body.sendInvitationEmail ? InvitationStatus.PENDING : InvitationStatus.NOT_SENT,
          branchAccess: { create: [{ branchId: body.primaryBranchId }] },
          departmentAccess: { create: [{ departmentId: body.primaryDepartmentId }] },
          warehouseAccess: { create: body.warehouseIds.map((w) => ({ warehouseId: w })) },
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
      approvalLimitPaise: z.number().int().nonnegative().optional().nullable(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.user.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: body,
    });
    if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Staff member not found.');
    return sendSuccess(res, { id: String(req.params.id) }, 'Staff record updated.');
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

// ---- Approval Rules ----
adminRouter.get('/approval-rules', async (req, res, next) => {
  try {
    const rules = await prisma.approvalRule.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { steps: { orderBy: { sequence: 'asc' } } },
      orderBy: { transactionType: 'asc' },
    });
    return sendSuccess(res, rules);
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/approval-rules', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2),
      transactionType: z.nativeEnum(ApprovalTransactionType),
      minAmountPaise: z.number().int().min(0).default(0),
      maxAmountPaise: z.number().int().positive().optional().nullable(),
      approverRole: z.nativeEnum(UserRole),
      description: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const rule = await prisma.approvalRule.create({
      data: {
        organizationId: req.auth!.organizationId,
        name: body.name,
        transactionType: body.transactionType,
        minAmountPaise: body.minAmountPaise,
        maxAmountPaise: body.maxAmountPaise ?? null,
        description: body.description,
        steps: {
          create: [{ sequence: 1, approverRole: body.approverRole, requiredApprovals: 1 }],
        },
      },
      include: { steps: true },
    });
    return sendSuccess(res, rule, 'Approval rule created.', 201);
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
