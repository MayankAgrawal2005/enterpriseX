import { Router } from 'express';
import { z } from 'zod';
import {
  BillingInterval,
  InvitationStatus,
  OrganizationLifecycleStatus,
  PaymentPurpose,
  RecordStatus,
  RegistrationStatus,
  SubscriptionStatus,
  UserRole,
} from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requirePlatformAdmin } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { generateOpaqueToken, sha256Hex } from '../../utils/crypto';
import { sendPlatformEmail, sendTransactionalEmail } from '../../integrations/brevo';
import { isRedisHealthy } from '../../config/redis';
import { isPythonServiceHealthy } from '../../integrations/pythonClient';
import { isSupabaseStorageConfigured } from '../../integrations/supabaseStorage';
import {
  createRazorpayTestOrder,
  isRazorpayConfigured,
  verifyRazorpayPaymentSignature,
} from '../../integrations/razorpay';
import { OrganizationProvisioningService } from './provisioning.service';

export const platformRouter = Router();
platformRouter.use(authenticate, requirePlatformAdmin);

// ---- 1. Platform Dashboard ----
platformRouter.get('/dashboard', async (_req, res, next) => {
  try {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [
      totalCompanies,
      activeCompanies,
      pendingRegistrations,
      suspendedCompanies,
      totalOrgUsers,
      activeSubscriptions,
      monthlyPaymentsAgg,
      outstandingInvoicesAgg,
      allOrgs,
      allSubscriptions,
      recentRegistrations,
      pendingRequests,
      recentlyActivated,
      recentAudit,
      redisOk,
      pythonOk,
    ] = await Promise.all([
      prisma.organization.count(),
      prisma.organization.count({ where: { lifecycleStatus: OrganizationLifecycleStatus.ACTIVE } }),
      prisma.companyRegistration.count({
        where: { status: { in: [RegistrationStatus.PENDING, RegistrationStatus.UNDER_REVIEW] } },
      }),
      prisma.organization.count({ where: { lifecycleStatus: OrganizationLifecycleStatus.SUSPENDED } }),
      prisma.user.count({ where: { organizationId: { not: null } } }),
      prisma.companySubscription.count({ where: { status: SubscriptionStatus.ACTIVE } }),
      prisma.platformPayment.aggregate({
        where: { status: 'VERIFIED', paidAt: { gte: monthStart } },
        _sum: { amountPaise: true },
      }),
      prisma.platformBillingInvoice.aggregate({
        where: { paymentStatus: { in: ['UNPAID', 'OVERDUE', 'PARTIALLY_PAID'] } },
        _sum: { amountPaise: true },
      }),
      prisma.organization.findMany({
        select: { id: true, industry: true, lifecycleStatus: true, createdAt: true },
      }),
      prisma.companySubscription.findMany({
        include: { plan: { select: { name: true, code: true } } },
      }),
      prisma.companyRegistration.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { selectedPlan: { select: { name: true, code: true } } },
      }),
      prisma.companyRegistration.findMany({
        where: { status: { in: [RegistrationStatus.PENDING, RegistrationStatus.UNDER_REVIEW] } },
        orderBy: { createdAt: 'asc' },
        take: 5,
        include: { selectedPlan: { select: { name: true, code: true } } },
      }),
      prisma.organization.findMany({
        where: { lifecycleStatus: OrganizationLifecycleStatus.ACTIVE },
        orderBy: { activationDate: 'desc' },
        take: 5,
        select: { id: true, code: true, name: true, industry: true, activationDate: true, createdAt: true },
      }),
      prisma.platformAuditEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      isRedisHealthy(),
      isPythonServiceHealthy(),
    ]);

    const industryMap: Record<string, number> = {};
    const statusMap: Record<string, number> = {};
    const regMonthMap: Record<string, number> = {};

    for (const org of allOrgs) {
      industryMap[org.industry] = (industryMap[org.industry] || 0) + 1;
      statusMap[org.lifecycleStatus] = (statusMap[org.lifecycleStatus] || 0) + 1;
      const ym = org.createdAt.toISOString().slice(0, 7);
      regMonthMap[ym] = (regMonthMap[ym] || 0) + 1;
    }

    const planDistMap: Record<string, number> = {};
    for (const sub of allSubscriptions) {
      const label = sub.plan.name;
      planDistMap[label] = (planDistMap[label] || 0) + 1;
    }

    const recentPlatformPayments = await prisma.platformPayment.findMany({
      where: { status: 'VERIFIED' },
      orderBy: { paidAt: 'asc' },
      take: 100,
      select: { paidAt: true, amountPaise: true },
    });
    const revMonthMap: Record<string, number> = {};
    for (const p of recentPlatformPayments) {
      const ym = p.paidAt.toISOString().slice(0, 7);
      revMonthMap[ym] = (revMonthMap[ym] || 0) + Math.round(p.amountPaise / 100);
    }

    return sendSuccess(res, {
      kpis: {
        totalCompanies,
        activeCompanies,
        pendingRegistrations,
        suspendedCompanies,
        totalOrgUsers,
        activeSubscriptions,
        monthlyPlatformRevenuePaise: monthlyPaymentsAgg._sum?.amountPaise ?? 0,
        outstandingPlatformPaymentsPaise: outstandingInvoicesAgg._sum?.amountPaise ?? 0,
      },
      charts: {
        registrationsByMonth: Object.entries(regMonthMap).map(([month, count]) => ({ month, count })),
        companiesByIndustry: Object.entries(industryMap).map(([industry, count]) => ({ industry, count })),
        companiesByStatus: Object.entries(statusMap).map(([status, count]) => ({ status, count })),
        subscriptionDistribution: Object.entries(planDistMap).map(([plan, count]) => ({ plan, count })),
        platformRevenueTrend: Object.entries(revMonthMap).map(([month, amountInr]) => ({ month, amountInr })),
      },
      recentRegistrations,
      pendingRequests,
      recentlyActivated,
      recentActivity: recentAudit,
      integrationHealth: {
        database: 'CONNECTED',
        redis: redisOk ? 'CONNECTED' : 'DEGRADED',
        pythonService: pythonOk ? 'CONNECTED' : 'UNAVAILABLE',
        supabaseStorage: isSupabaseStorageConfigured() ? 'CONFIGURED' : 'NOT_CONFIGURED',
        brevoEmail: env.BREVO_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED',
        razorpay: isRazorpayConfigured() ? 'CONFIGURED' : 'NOT_CONFIGURED',
        groqAi: env.AI_ENABLED && env.AI_API_KEY ? 'CONFIGURED' : 'DISABLED',
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---- 2. Companies Management ----
platformRouter.get('/companies', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 10)));
    const search = String(req.query.search || '').trim();
    const industry = String(req.query.industry || '').trim();
    const status = String(req.query.status || '').trim();
    const planId = String(req.query.planId || '').trim();

    const where: Record<string, unknown> = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (industry) where.industry = industry;
    if (status) where.lifecycleStatus = status;
    if (planId) where.subscriptions = { some: { planId } };

    const [total, items] = await Promise.all([
      prisma.organization.count({ where }),
      prisma.organization.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          subscriptions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { plan: true },
          },
          users: {
            where: { role: UserRole.ERP_ADMIN },
            select: { id: true, fullName: true, email: true, invitationStatus: true, accountStatus: true },
            take: 1,
          },
          _count: { select: { users: true, branches: true, warehouses: true } },
        },
      }),
    ]);

    const mapped = items.map((item) => ({
      ...item,
      subscription: item.subscriptions[0] ?? null,
    }));

    return sendPaginated(res, mapped, total, page, limit);
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/companies', async (req, res, next) => {
  try {
    const schema = z.object({
      companyName: z.string().min(2),
      legalName: z.string().optional(),
      industry: z.string().min(2),
      companyEmail: z.string().email(),
      companyPhone: z.string().min(7),
      website: z.string().optional().or(z.literal('')),
      gstin: z.string().optional().or(z.literal('')),
      addressLine1: z.string().min(2),
      addressLine2: z.string().optional().or(z.literal('')),
      city: z.string().min(2),
      state: z.string().min(2),
      pinCode: z.string().min(4),
      country: z.string().default('India'),
      baseCurrency: z.literal('INR').default('INR'),
      timezone: z.string().default('Asia/Kolkata'),
      financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(4),
      planId: z.string().uuid(),
      adminFullName: z.string().min(2),
      adminEmail: z.string().email(),
      adminPhone: z.string().min(7),
      sendActivationEmail: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const provisioned = await OrganizationProvisioningService.provisionOrganization({
      ...body,
      actorUserId: req.auth!.userId,
      actorRole: req.auth!.role,
      requestId: res.locals.requestId as string,
    });
    return sendSuccess(res, provisioned, 'Company created and initialized successfully.', 201);
  } catch (err) {
    next(err);
  }
});

platformRouter.get('/companies/:id', async (req, res, next) => {
  try {
    const orgId = String(req.params.id);
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { plan: true },
        },
        users: {
          where: { role: UserRole.ERP_ADMIN },
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            email: true,
            phone: true,
            accountStatus: true,
            invitationStatus: true,
            lastLoginAt: true,
          },
        },
        _count: {
          select: {
            branches: true,
            departments: true,
            warehouses: true,
            users: true,
            products: true,
          },
        },
      },
    });
    if (!org) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Company not found.');

    const activity = await prisma.platformAuditEvent.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    return sendSuccess(res, {
      ...org,
      subscription: org.subscriptions[0] ?? null,
      platformActivity: activity,
    });
  } catch (err) {
    next(err);
  }
});

platformRouter.patch('/companies/:id', async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      legalName: z.string().min(2).optional(),
      industry: z.string().min(2).optional(),
      email: z.string().email().optional(),
      phone: z.string().min(5).optional(),
      website: z.string().optional().nullable(),
      gstin: z.string().optional().nullable(),
      city: z.string().optional(),
      state: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.organization.update({
      where: { id: String(req.params.id) },
      data: body,
    });
    return sendSuccess(res, updated, 'Company updated successfully.');
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/companies/:id/suspend', async (req, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().min(3) }).parse(req.body);
    const orgId = String(req.params.id);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Company not found.');

    const updated = await prisma.$transaction(async (tx) => {
      const nextOrg = await tx.organization.update({
        where: { id: orgId },
        data: {
          lifecycleStatus: OrganizationLifecycleStatus.SUSPENDED,
          suspensionDate: new Date(),
          suspensionReason: reason.trim(),
        },
      });
      await tx.refreshSession.updateMany({
        where: { user: { organizationId: orgId }, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.platformAuditEvent.create({
        data: {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          organizationId: orgId,
          action: 'ORGANIZATION_SUSPENDED',
          entityType: 'Organization',
          entityReference: org.code,
          detailsJson: { reason: reason.trim() },
          requestId: (res.locals.requestId as string) || 'platform',
        },
      });
      return nextOrg;
    });
    return sendSuccess(res, updated, 'Company suspended and active sessions revoked.');
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/companies/:id/reactivate', async (req, res, next) => {
  try {
    const orgId = String(req.params.id);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Company not found.');

    const updated = await prisma.$transaction(async (tx) => {
      const nextOrg = await tx.organization.update({
        where: { id: orgId },
        data: {
          lifecycleStatus: OrganizationLifecycleStatus.ACTIVE,
          suspensionDate: null,
          suspensionReason: null,
        },
      });
      await tx.platformAuditEvent.create({
        data: {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          organizationId: orgId,
          action: 'ORGANIZATION_REACTIVATED',
          entityType: 'Organization',
          entityReference: org.code,
          requestId: (res.locals.requestId as string) || 'platform',
        },
      });
      return nextOrg;
    });
    return sendSuccess(res, updated, 'Company reactivated successfully.');
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/companies/:id/change-subscription', async (req, res, next) => {
  try {
    const { planId } = z.object({ planId: z.string().uuid() }).parse(req.body);
    const orgId = String(req.params.id);
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan || plan.status !== RecordStatus.ACTIVE) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid or inactive subscription plan.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.companySubscription.findFirst({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
      });

      const sub = existing
        ? await tx.companySubscription.update({
            where: { id: existing.id },
            data: {
              planId: plan.id,
              planNameSnapshot: plan.name,
              pricePaiseSnapshot: plan.pricePaise,
              billingInterval: plan.billingInterval,
              status: SubscriptionStatus.ACTIVE,
            },
            include: { plan: true },
          })
        : await tx.companySubscription.create({
            data: {
              subscriptionNumber: `SUB-${Date.now()}`,
              organizationId: orgId,
              planId: plan.id,
              planNameSnapshot: plan.name,
              pricePaiseSnapshot: plan.pricePaise,
              billingInterval: plan.billingInterval,
              status: SubscriptionStatus.ACTIVE,
              startDate: new Date(),
            },
            include: { plan: true },
          });

      await tx.platformAuditEvent.create({
        data: {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          organizationId: orgId,
          action: 'SUBSCRIPTION_CHANGED',
          entityType: 'Organization',
          detailsJson: { planCode: plan.code },
          requestId: (res.locals.requestId as string) || 'platform',
        },
      });
      return sub;
    });
    return sendSuccess(res, updated, 'Subscription plan updated.');
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/companies/:id/resend-invitation', async (req, res, next) => {
  try {
    const orgId = String(req.params.id);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Company not found.');

    const admin = await prisma.user.findFirst({
      where: { organizationId: orgId, role: UserRole.ERP_ADMIN },
    });
    if (!admin) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'ERP Administrator not found for this company.');
    if (admin.invitationStatus === InvitationStatus.ACCEPTED) {
      throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Administrator has already activated their account.');
    }

    const rawToken = generateOpaqueToken(32);
    await prisma.$transaction(async (tx) => {
      await tx.staffInvitation.updateMany({
        where: { userId: admin.id, status: InvitationStatus.PENDING },
        data: { status: InvitationStatus.REVOKED },
      });
      await tx.staffInvitation.create({
        data: {
          userId: admin.id,
          tokenHash: sha256Hex(rawToken),
          status: InvitationStatus.PENDING,
          expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        },
      });
      await tx.user.update({
        where: { id: admin.id },
        data: { invitationStatus: InvitationStatus.PENDING },
      });
    });

    let deliveryStatus = 'SKIPPED_SYNTHETIC_DOMAIN';
    if (!admin.email.endsWith('@example.com')) {
      const link = `${env.APP_URL}/activate-account?token=${rawToken}`;
      const emailRes = await sendTransactionalEmail({
        organizationId: orgId,
        eventType: 'COMPANY_ADMIN_ACTIVATION_RESEND',
        recipient: admin.email,
        templateName: 'company_admin_activation',
        subject: `Activate Your ${org.name} EnterpriseX Workspace`,
        htmlContent: `<p>Hello ${admin.fullName},</p><p>Click <a href="${link}">here</a> to activate your EnterpriseX ERP Administrator account for <strong>${org.name}</strong>.</p>`,
        relatedRecordId: admin.id,
      });
      deliveryStatus = emailRes.status;
      if (emailRes.status === 'FAILED') {
        await prisma.user.update({
          where: { id: admin.id },
          data: { invitationStatus: InvitationStatus.FAILED },
        });
      }
    }

    return sendSuccess(
      res,
      {
        deliveryStatus,
        activationToken: env.NODE_ENV === 'test' ? rawToken : undefined,
      },
      deliveryStatus === 'FAILED'
        ? 'Invitation delivery failed. Please check Brevo configuration.'
        : 'Administrator activation invitation processed.'
    );
  } catch (err) {
    next(err);
  }
});

// ---- 3. Registration Requests ----
platformRouter.get('/registrations', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 10)));
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim();

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { companyName: { contains: search, mode: 'insensitive' } },
        { registrationRef: { contains: search, mode: 'insensitive' } },
        { adminEmail: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.companyRegistration.count({ where }),
      prisma.companyRegistration.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { selectedPlan: true },
      }),
    ]);
    return sendPaginated(res, items, total, page, limit);
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/registrations/:id/start-review', async (req, res, next) => {
  try {
    const reg = await prisma.companyRegistration.findUnique({ where: { id: String(req.params.id) } });
    if (!reg) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Registration request not found.');
    if (reg.status !== RegistrationStatus.PENDING) {
      throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only pending registrations can enter review.');
    }
    const updated = await prisma.companyRegistration.update({
      where: { id: reg.id },
      data: { status: RegistrationStatus.UNDER_REVIEW, reviewedByUserId: req.auth!.userId },
    });
    return sendSuccess(res, updated, 'Registration marked as under review.');
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/registrations/:id/approve', async (req, res, next) => {
  try {
    const schema = z.object({
      planId: z.string().uuid().optional(),
      remarks: z.string().max(500).optional(),
      sendActivationEmail: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const regId = String(req.params.id);

    const reg = await prisma.companyRegistration.findUnique({ where: { id: regId } });
    if (!reg) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Registration request not found.');

    if (reg.status === RegistrationStatus.REJECTED || reg.status === RegistrationStatus.CANCELLED) {
      throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Rejected or cancelled registration cannot be approved.');
    }

    if (reg.status === RegistrationStatus.APPROVED && reg.provisionedOrgId) {
      const existingOrg = await prisma.organization.findUnique({ where: { id: reg.provisionedOrgId } });
      return sendSuccess(
        res,
        { registration: reg, organization: existingOrg, alreadyApproved: true },
        'Registration was already approved.'
      );
    }

    const provisioned = await OrganizationProvisioningService.provisionOrganization({
      registrationId: reg.id,
      companyName: reg.companyName,
      legalName: reg.legalName,
      industry: reg.industry,
      companyEmail: reg.companyEmail,
      companyPhone: reg.companyPhone,
      website: reg.website,
      gstin: reg.gstin,
      pan: reg.pan,
      logoPath: reg.logoDocumentKey,
      description: reg.description,
      addressLine1: reg.addressLine1,
      addressLine2: reg.addressLine2,
      city: reg.city,
      state: reg.state,
      pinCode: reg.pinCode,
      country: reg.country,
      baseCurrency: reg.baseCurrency,
      timezone: reg.timezone,
      financialYearStartMonth: reg.financialYearStart,
      planId: body.planId || reg.selectedPlanId,
      adminFullName: reg.adminFullName,
      adminEmail: reg.adminEmail,
      adminPhone: reg.adminPhone,
      sendActivationEmail: body.sendActivationEmail,
      actorUserId: req.auth!.userId,
      actorRole: req.auth!.role,
      requestId: res.locals.requestId as string,
    });

    const updatedReg = await prisma.companyRegistration.update({
      where: { id: reg.id },
      data: {
        status: RegistrationStatus.APPROVED,
        selectedPlanId: body.planId || reg.selectedPlanId,
        reviewedByUserId: req.auth!.userId,
        reviewedAt: new Date(),
        adminRemarks: body.remarks?.trim() || null,
        provisionedOrgId: provisioned.organization.id,
      },
    });

    return sendSuccess(
      res,
      {
        registration: updatedReg,
        organization: provisioned.organization,
        adminUser: provisioned.adminUser,
        activationToken: provisioned.activationToken,
        emailDelivery: provisioned.emailDelivery,
      },
      'Company registration approved and workspace initialized.'
    );
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/registrations/:id/reject', async (req, res, next) => {
  try {
    const schema = z.object({
      rejectionReason: z.string().min(3, 'Rejection reason is required.').max(500),
      sendRejectionEmail: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const reg = await prisma.companyRegistration.findUnique({ where: { id: String(req.params.id) } });
    if (!reg) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Registration request not found.');
    if (reg.status === RegistrationStatus.APPROVED) {
      throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Approved registration cannot be rejected.');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextReg = await tx.companyRegistration.update({
        where: { id: reg.id },
        data: {
          status: RegistrationStatus.REJECTED,
          rejectionReason: body.rejectionReason.trim(),
          reviewedByUserId: req.auth!.userId,
          reviewedAt: new Date(),
        },
      });
      await tx.platformAuditEvent.create({
        data: {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          action: 'COMPANY_REGISTRATION_REJECTED',
          entityType: 'CompanyRegistration',
          entityReference: reg.registrationRef,
          detailsJson: { rejectionReason: body.rejectionReason.trim() },
          requestId: (res.locals.requestId as string) || 'platform',
        },
      });
      return nextReg;
    });

    if (body.sendRejectionEmail && !reg.adminEmail.endsWith('@example.com') && env.BREVO_API_KEY) {
      await sendPlatformEmail({
        recipient: reg.adminEmail,
        subject: `EnterpriseX Registration Update — ${reg.registrationRef}`,
        htmlContent: `<p>Hello ${reg.adminFullName},</p><p>Your registration request <strong>${reg.registrationRef}</strong> for <strong>${reg.companyName}</strong> was not approved.</p><p>Reason: ${body.rejectionReason.trim()}</p>`,
      });
    }

    return sendSuccess(res, updated, 'Registration request rejected.');
  } catch (err) {
    next(err);
  }
});

// ---- 4. Company Administrators ----
platformRouter.get('/administrators', async (_req, res, next) => {
  try {
    const admins = await prisma.user.findMany({
      where: { role: UserRole.ERP_ADMIN, organizationId: { not: null } },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        email: true,
        phone: true,
        accountStatus: true,
        invitationStatus: true,
        lastLoginAt: true,
        organization: { select: { id: true, code: true, name: true, lifecycleStatus: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, admins);
  } catch (err) {
    next(err);
  }
});

// ---- 5. Subscription Plans ----
platformRouter.get('/plans', async (_req, res, next) => {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      orderBy: { pricePaise: 'asc' },
      include: { _count: { select: { subscriptions: true } } },
    });
    return sendSuccess(res, plans);
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/plans', async (req, res, next) => {
  try {
    const schema = z.object({
      code: z.string().min(2).max(30),
      name: z.string().min(2).max(80),
      description: z.string().max(300).optional(),
      pricePaise: z.number().int().min(0),
      billingInterval: z.nativeEnum(BillingInterval).default(BillingInterval.MONTHLY),
      maxActiveStaff: z.number().int().min(1),
      maxActiveBranches: z.number().int().min(1),
      maxActiveWarehouses: z.number().int().min(1),
      maxActiveProducts: z.number().int().min(1),
      aiEnabled: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const created = await prisma.subscriptionPlan.create({
      data: { ...body, code: body.code.trim().toUpperCase(), status: RecordStatus.ACTIVE },
    });
    return sendSuccess(res, created, 'Subscription plan created.', 201);
  } catch (err) {
    next(err);
  }
});

platformRouter.patch('/plans/:id', async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(2).optional(),
      description: z.string().optional().nullable(),
      pricePaise: z.number().int().min(0).optional(),
      maxActiveStaff: z.number().int().min(1).optional(),
      maxActiveBranches: z.number().int().min(1).optional(),
      maxActiveWarehouses: z.number().int().min(1).optional(),
      maxActiveProducts: z.number().int().min(1).optional(),
      aiEnabled: z.boolean().optional(),
      status: z.nativeEnum(RecordStatus).optional(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.subscriptionPlan.update({
      where: { id: String(req.params.id) },
      data: body,
    });
    return sendSuccess(res, updated, 'Subscription plan updated.');
  } catch (err) {
    next(err);
  }
});

// ---- 6. Company Subscriptions ----
platformRouter.get('/subscriptions', async (_req, res, next) => {
  try {
    const subs = await prisma.companySubscription.findMany({
      include: {
        organization: { select: { id: true, code: true, name: true, lifecycleStatus: true } },
        plan: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, subs);
  } catch (err) {
    next(err);
  }
});

// ---- 7. Platform Billing & Razorpay Test Mode ----
platformRouter.get('/billing', async (_req, res, next) => {
  try {
    const [invoices, payments] = await Promise.all([
      prisma.platformBillingInvoice.findMany({
        include: {
          organization: { select: { id: true, code: true, name: true } },
          subscription: { include: { plan: { select: { id: true, code: true, name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.platformPayment.findMany({
        include: {
          billingInvoice: {
            select: {
              invoiceNumber: true,
              organization: { select: { id: true, code: true, name: true } },
            },
          },
        },
        orderBy: { paidAt: 'desc' },
      }),
    ]);
    return sendSuccess(res, { invoices, payments });
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/billing/invoices', async (req, res, next) => {
  try {
    const schema = z.object({
      organizationId: z.string().uuid(),
      subscriptionId: z.string().uuid().optional(),
      billingPeriod: z.string().min(2).default(() => new Date().toISOString().slice(0, 7)),
      amountPaise: z.number().int().positive(),
      dueDate: z.string(),
    });
    const body = schema.parse(req.body);
    const sub = body.subscriptionId
      ? await prisma.companySubscription.findUnique({ where: { id: body.subscriptionId } })
      : await prisma.companySubscription.findFirst({
          where: { organizationId: body.organizationId },
          orderBy: { createdAt: 'desc' },
        });
    if (!sub) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Company subscription not found.');
    }

    const invoice = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "PlatformSequence" ("id", "prefix", "lastNumber")
        VALUES (gen_random_uuid(), 'PINV', 0)
        ON CONFLICT ("prefix") DO NOTHING
      `;
      const seq = await tx.$queryRaw<Array<{ lastNumber: number }>>`
        UPDATE "PlatformSequence"
        SET "lastNumber" = "lastNumber" + 1
        WHERE "prefix" = 'PINV'
        RETURNING "lastNumber"
      `;
      const invoiceNumber = `PINV-${String(seq[0].lastNumber).padStart(4, '0')}`;
      return tx.platformBillingInvoice.create({
        data: {
          invoiceNumber,
          organizationId: body.organizationId,
          subscriptionId: sub.id,
          billingPeriod: body.billingPeriod,
          amountPaise: body.amountPaise,
          dueDate: new Date(body.dueDate),
          paymentStatus: 'UNPAID',
        },
      });
    });
    return sendSuccess(res, invoice, 'Platform billing invoice generated.', 201);
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/billing/invoices/:id/razorpay-order', async (req, res, next) => {
  try {
    const inv = await prisma.platformBillingInvoice.findUnique({
      where: { id: String(req.params.id) },
      include: { organization: true },
    });
    if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Platform billing invoice not found.');
    if (inv.paymentStatus === 'PAID') {
      throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'Invoice is already paid.');
    }
    const order = await createRazorpayTestOrder({
      amountPaise: inv.amountPaise,
      receipt: inv.invoiceNumber,
      notes: {
        purpose: PaymentPurpose.PLATFORM_SUBSCRIPTION,
        platformInvoiceId: inv.id,
        organizationId: inv.organizationId,
      },
    });
    await prisma.platformBillingInvoice.update({
      where: { id: inv.id },
      data: { razorpayOrderId: order.id },
    });
    return sendSuccess(res, {
      orderId: order.id,
      amountPaise: order.amount,
      currency: order.currency,
      keyId: env.RAZORPAY_KEY_ID,
      purpose: PaymentPurpose.PLATFORM_SUBSCRIPTION,
    });
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/billing/invoices/:id/verify-razorpay', async (req, res, next) => {
  try {
    const schema = z.object({
      razorpayOrderId: z.string(),
      razorpayPaymentId: z.string(),
      razorpaySignature: z.string(),
    });
    const body = schema.parse(req.body);
    const valid = verifyRazorpayPaymentSignature({
      orderId: body.razorpayOrderId,
      paymentId: body.razorpayPaymentId,
      signature: body.razorpaySignature,
    });
    if (!valid) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid Razorpay payment signature.');
    }

    const inv = await prisma.platformBillingInvoice.findUnique({ where: { id: String(req.params.id) } });
    if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Platform billing invoice not found.');

    const existing = await prisma.platformPayment.findUnique({
      where: { providerPayId: body.razorpayPaymentId },
    });
    if (existing) {
      return sendSuccess(res, existing, 'Platform payment already recorded.');
    }

    const payment = await prisma.$transaction(async (tx) => {
      const created = await tx.platformPayment.create({
        data: {
          billingInvoiceId: inv.id,
          organizationId: inv.organizationId,
          purpose: PaymentPurpose.PLATFORM_SUBSCRIPTION,
          amountPaise: inv.amountPaise,
          paymentMethod: 'RAZORPAY_TEST',
          providerOrderId: body.razorpayOrderId,
          providerPayId: body.razorpayPaymentId,
          status: 'VERIFIED',
        },
      });
      await tx.platformBillingInvoice.update({
        where: { id: inv.id },
        data: {
          paymentStatus: 'PAID',
          paymentMethod: 'RAZORPAY_TEST',
          transactionReference: body.razorpayPaymentId,
          paidAt: new Date(),
        },
      });
      await tx.platformAuditEvent.create({
        data: {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          organizationId: inv.organizationId,
          action: 'PLATFORM_PAYMENT_POSTED',
          entityType: 'PlatformBillingInvoice',
          entityReference: inv.invoiceNumber,
          detailsJson: { amountPaise: inv.amountPaise, purpose: PaymentPurpose.PLATFORM_SUBSCRIPTION },
          requestId: (res.locals.requestId as string) || 'platform',
        },
      });
      return created;
    });

    return sendSuccess(res, payment, 'Platform subscription payment verified and posted.');
  } catch (err) {
    next(err);
  }
});

// ---- 8. All Organization Users (Sanitized Metadata) ----
platformRouter.get('/users', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 10)));
    const search = String(req.query.search || '').trim();
    const where: Record<string, unknown> = { organizationId: { not: null } };
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    const [total, items] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          email: true,
          role: true,
          accountStatus: true,
          invitationStatus: true,
          lastLoginAt: true,
          organization: { select: { id: true, code: true, name: true } },
        },
      }),
    ]);
    return sendPaginated(res, items, total, page, limit);
  } catch (err) {
    next(err);
  }
});

// ---- 9. Platform Analytics & CSV Export ----
platformRouter.get('/analytics', async (req, res, next) => {
  try {
    const companies = await prisma.organization.findMany({
      include: {
        subscriptions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { plan: { select: { name: true, pricePaise: true } } },
        },
        _count: { select: { users: true, products: true, branches: true, warehouses: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (req.query.format === 'csv') {
      const header = 'Code,Name,Industry,LifecycleStatus,Plan,StaffCount,Branches,Warehouses,Products\n';
      const rows = companies
        .map(
          (c) =>
            `"${c.code}","${c.name.replace(/"/g, '""')}","${c.industry}","${c.lifecycleStatus}","${c.subscriptions[0]?.plan.name ?? 'None'}",${c._count.users},${c._count.branches},${c._count.warehouses},${c._count.products}`
        )
        .join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="enterprisex-platform-analytics.csv"');
      return res.send(header + rows);
    }
    return sendSuccess(res, {
      companies: companies.map((c) => ({ ...c, subscription: c.subscriptions[0] ?? null })),
    });
  } catch (err) {
    next(err);
  }
});

// ---- 10. Integration Monitoring & System Operations ----
platformRouter.get('/integrations', async (_req, res, next) => {
  try {
    const [redisOk, pythonOk, recentEmails] = await Promise.all([
      isRedisHealthy(),
      isPythonServiceHealthy(),
      prisma.emailDeliveryLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          eventType: true,
          status: true,
          provider: true,
          createdAt: true,
          organization: { select: { code: true, name: true } },
        },
      }),
    ]);
    return sendSuccess(res, {
      services: {
        postgresql: 'CONNECTED',
        redis: redisOk ? 'CONNECTED' : 'DEGRADED',
        pythonService: pythonOk ? 'CONNECTED' : 'UNAVAILABLE',
        supabaseStorage: isSupabaseStorageConfigured() ? 'CONFIGURED' : 'NOT_CONFIGURED',
        brevoEmail: env.BREVO_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED',
        razorpayTest: isRazorpayConfigured() ? 'CONFIGURED' : 'NOT_CONFIGURED',
        groqAi: env.AI_ENABLED && env.AI_API_KEY ? 'CONFIGURED' : 'DISABLED',
      },
      recentEmails,
    });
  } catch (err) {
    next(err);
  }
});

platformRouter.get('/system', async (_req, res, next) => {
  try {
    const [sequences, pendingOutbox, failedOutbox] = await Promise.all([
      prisma.platformSequence.findMany({ orderBy: { prefix: 'asc' } }),
      prisma.outboxEvent.count({ where: { status: 'PENDING' } }),
      prisma.outboxEvent.count({ where: { status: 'FAILED' } }),
    ]);
    return sendSuccess(res, {
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      sequences,
      outbox: { pending: pendingOutbox, failed: failedOutbox },
    });
  } catch (err) {
    next(err);
  }
});

// ---- 11. Platform Audit Logs ----
platformRouter.get('/audit', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 10)));
    const [total, items] = await Promise.all([
      prisma.platformAuditEvent.count(),
      prisma.platformAuditEvent.findMany({
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return sendPaginated(res, items, total, page, limit);
  } catch (err) {
    next(err);
  }
});

// ---- 12. Platform Settings ----
platformRouter.get('/settings', async (_req, res, next) => {
  try {
    const settings = await prisma.platformSettings.findFirst();
    return sendSuccess(res, settings);
  } catch (err) {
    next(err);
  }
});

platformRouter.patch('/settings', async (req, res, next) => {
  try {
    const schema = z.object({
      platformName: z.string().min(2).optional(),
      supportEmail: z.string().email().optional(),
      supportPhone: z.string().optional().nullable(),
      requireManualApproval: z.boolean().optional(),
      companyRegistrationEnabled: z.boolean().optional(),
    });
    const body = schema.parse(req.body);
    const existing = await prisma.platformSettings.findFirst();
    const updated = existing
      ? await prisma.platformSettings.update({ where: { id: existing.id }, data: body })
      : await prisma.platformSettings.create({ data: { ...body } });
    return sendSuccess(res, updated, 'Platform settings updated.');
  } catch (err) {
    next(err);
  }
});

// ---- 13. Platform Notifications ----
platformRouter.get('/notifications', async (_req, res, next) => {
  try {
    const [items, unreadCount] = await Promise.all([
      prisma.platformNotification.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
      prisma.platformNotification.count({ where: { isRead: false } }),
    ]);
    return sendSuccess(res, { items, unreadCount });
  } catch (err) {
    next(err);
  }
});

platformRouter.post('/notifications/mark-read', async (_req, res, next) => {
  try {
    await prisma.platformNotification.updateMany({
      where: { isRead: false },
      data: { isRead: true },
    });
    return sendSuccess(res, null, 'Notifications marked as read.');
  } catch (err) {
    next(err);
  }
});
