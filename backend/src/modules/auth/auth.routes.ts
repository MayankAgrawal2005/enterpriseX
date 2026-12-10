import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { AccountStatus, InvitationStatus } from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError, sendSuccess } from '../../utils/errors';
import { generateOpaqueToken, sha256Hex } from '../../utils/crypto';
import { recordAuditEvent } from '../../utils/audit';
import { authenticate } from '../../middleware/auth';
import { loginRateLimiter } from '../../middleware/rateLimit';
import { sendTransactionalEmail } from '../../integrations/brevo';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
  rememberMe: z.boolean().optional().default(false),
});

function signAccessToken(user: { id: string; organizationId: string | null; role: string }) {
  return jwt.sign(
    { sub: user.id, orgId: user.organizationId, role: user.role },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'] }
  );
}

function setAuthCookies(res: import('express').Response, accessToken: string, refreshToken: string, rememberMe = false) {
  const isProd = env.NODE_ENV === 'production';
  res.cookie('access_token', accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  res.cookie('refresh_token', refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

authRouter.post('/login', loginRateLimiter, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const email = body.email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        organization: { select: { id: true, name: true, code: true, baseCurrency: true, lifecycleStatus: true } },
        primaryBranch: { select: { id: true, name: true, code: true } },
        primaryDepartment: { select: { id: true, name: true, code: true } },
        branchAccess: { select: { branchId: true } },
        departmentAccess: { select: { departmentId: true } },
        warehouseAccess: { select: { warehouseId: true } },
      },
    });

    if (!user || !user.passwordHash) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid email or password.');
    }

    if (user.role !== 'PLATFORM_SUPER_ADMIN') {
      if (!user.organization) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Organization membership is missing.');
      }
      if (user.organization.lifecycleStatus === 'SUSPENDED') {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'Your organization account is currently suspended. Please contact your organization administrator or EnterpriseX support.'
        );
      }
      if (user.organization.lifecycleStatus === 'INACTIVE') {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Your organization account is currently inactive.');
      }
      if (user.organization.lifecycleStatus === 'PENDING_ACTIVATION') {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'Your organization account is pending activation. Please use your activation link.'
        );
      }
    }

    if (user.invitationStatus !== InvitationStatus.ACCEPTED) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Account invitation has not been activated.');
    }

    if (user.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Your account is inactive. Contact your administrator.');
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash);
    if (!valid) {
      await prisma.$transaction(async (tx) => {
        if (user.organizationId) {
          await recordAuditEvent(tx, {
            organizationId: user.organizationId,
            actorUserId: user.id,
            actorRole: user.role,
            action: 'FAILED_LOGIN',
            module: 'AUTH',
            entityType: 'User',
            entityId: user.id,
            entityReference: user.email,
            requestId: res.locals.requestId as string,
          });
        } else {
          await tx.platformAuditEvent.create({
            data: {
              actorUserId: user.id,
              actorEmail: user.email,
              action: 'FAILED_LOGIN',
              entityType: 'User',
              entityReference: user.email,
              requestId: res.locals.requestId as string,
            },
          });
        }
      });
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid email or password.');
    }

    const accessToken = signAccessToken(user);
    const rawRefreshToken = generateOpaqueToken(32);
    const refreshHash = sha256Hex(rawRefreshToken);

    await prisma.$transaction(async (tx) => {
      await tx.refreshSession.create({
        data: {
          userId: user.id,
          tokenHash: refreshHash,
          expiresAt: new Date(Date.now() + (body.rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000),
          userAgent: req.headers['user-agent']?.slice(0, 200),
          ipAddress: req.ip,
        },
      });
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });
      if (user.organizationId) {
        await recordAuditEvent(tx, {
          organizationId: user.organizationId,
          actorUserId: user.id,
          actorRole: user.role,
          action: 'LOGIN',
          module: 'AUTH',
          entityType: 'User',
          entityId: user.id,
          entityReference: user.email,
          requestId: res.locals.requestId as string,
        });
      } else {
        await tx.platformAuditEvent.create({
          data: {
            actorUserId: user.id,
            actorEmail: user.email,
            action: 'LOGIN',
            entityType: 'User',
            entityReference: user.email,
            requestId: res.locals.requestId as string,
          },
        });
      }
    });

    setAuthCookies(res, accessToken, rawRefreshToken, body.rememberMe);

    return sendSuccess(
      res,
      {
        accessToken,
        redirectPath: user.role === 'PLATFORM_SUPER_ADMIN' ? '/platform/dashboard' : '/dashboard',
        user: {
          id: user.id,
          employeeCode: user.employeeCode,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
          role: user.role,
          organizationId: user.organizationId,
          organization: user.organization,
          primaryBranch: user.primaryBranch,
          primaryDepartment: user.primaryDepartment,
          approvalLimitPaise: user.approvalLimitPaise,
          branchIds: user.branchAccess.map((b) => b.branchId),
          departmentIds: user.departmentAccess.map((d) => d.departmentId),
          warehouseIds: user.warehouseAccess.map((w) => w.warehouseId),
          accountStatus: user.accountStatus,
        },
      },
      'Signed in successfully.'
    );
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const rawRefresh = req.cookies?.refresh_token as string | undefined;
    if (!rawRefresh) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Refresh token missing.');
    }

    const tokenHash = sha256Hex(rawRefresh);
    const session = await prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            organization: { select: { lifecycleStatus: true } },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Refresh session expired or revoked.');
    }

    if (session.user.accountStatus !== AccountStatus.ACTIVE) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Account is inactive.');
    }

    if (
      session.user.role !== 'PLATFORM_SUPER_ADMIN' &&
      session.user.organization?.lifecycleStatus === 'SUSPENDED'
    ) {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Your organization account is currently suspended. Please contact your organization administrator or EnterpriseX support.'
      );
    }

    if (
      session.user.role !== 'PLATFORM_SUPER_ADMIN' &&
      session.user.organization?.lifecycleStatus !== 'ACTIVE'
    ) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Your organization account is not active.');
    }

    const newRawRefresh = generateOpaqueToken(32);
    const newHash = sha256Hex(newRawRefresh);
    const accessToken = signAccessToken(session.user);

    await prisma.$transaction(async (tx) => {
      await tx.refreshSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      await tx.refreshSession.create({
        data: {
          userId: session.userId,
          tokenHash: newHash,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          userAgent: req.headers['user-agent']?.slice(0, 200),
          ipAddress: req.ip,
        },
      });
    });

    setAuthCookies(res, accessToken, newRawRefresh, false);
    return sendSuccess(res, { accessToken }, 'Session refreshed.');
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', authenticate, async (req, res, next) => {
  try {
    const rawRefresh = req.cookies?.refresh_token as string | undefined;
    if (rawRefresh) {
      await prisma.refreshSession.updateMany({
        where: { tokenHash: sha256Hex(rawRefresh), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    if (req.auth) {
      await prisma.$transaction(async (tx) => {
        if (req.auth!.organizationId) {
          await recordAuditEvent(tx, {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            action: 'LOGOUT',
            module: 'AUTH',
            entityType: 'User',
            entityId: req.auth!.userId,
            entityReference: req.auth!.email,
            requestId: res.locals.requestId as string,
          });
        } else {
          await tx.platformAuditEvent.create({
            data: {
              actorUserId: req.auth!.userId,
              actorEmail: req.auth!.email,
              action: 'LOGOUT',
              entityType: 'User',
              entityReference: req.auth!.email,
              requestId: res.locals.requestId as string,
            },
          });
        }
      });
    }
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/' });
    return sendSuccess(res, null, 'Signed out successfully.');
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      include: {
        organization: { select: { id: true, name: true, code: true, baseCurrency: true } },
        primaryBranch: { select: { id: true, name: true, code: true } },
        primaryDepartment: { select: { id: true, name: true, code: true } },
        branchAccess: { select: { branchId: true } },
        departmentAccess: { select: { departmentId: true } },
        warehouseAccess: { select: { warehouseId: true } },
      },
    });
    if (!user) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found.');
    }
    return sendSuccess(res, {
      id: user.id,
      employeeCode: user.employeeCode,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      organizationId: user.organizationId,
      organization: user.organization,
      primaryBranch: user.primaryBranch,
      primaryDepartment: user.primaryDepartment,
      approvalLimitPaise: user.approvalLimitPaise,
      branchIds: user.branchAccess.map((b) => b.branchId),
      departmentIds: user.departmentAccess.map((d) => d.departmentId),
      warehouseIds: user.warehouseAccess.map((w) => w.warehouseId),
      accountStatus: user.accountStatus,
      invitationStatus: user.invitationStatus,
      lastLoginAt: user.lastLoginAt,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/profile', authenticate, async (req, res, next) => {
  try {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      phone: z.string().max(30).optional().nullable(),
    });
    const body = schema.parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: {
        fullName: body.fullName.trim(),
        phone: body.phone ?? null,
      },
      select: {
        id: true,
        employeeCode: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
      },
    });
    return sendSuccess(res, updated, 'Profile updated successfully.');
  } catch (err) {
    next(err);
  }
});

authRouter.post('/change-password', authenticate, async (req, res, next) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
    });
    const body = schema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user || !user.passwordHash) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found.');
    }

    const valid = await bcrypt.compare(body.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Current password is incorrect.');
    }

    const newHash = await bcrypt.hash(body.newPassword, 10);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash },
      });
      await tx.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (user.organizationId) {
        await recordAuditEvent(tx, {
          organizationId: user.organizationId,
          actorUserId: user.id,
          actorRole: user.role,
          action: 'CHANGE_PASSWORD',
          module: 'AUTH',
          entityType: 'User',
          entityId: user.id,
          requestId: res.locals.requestId as string,
        });
      } else {
        await tx.platformAuditEvent.create({
          data: {
            actorUserId: user.id,
            actorEmail: user.email,
            action: 'CHANGE_PASSWORD',
            entityType: 'User',
            entityReference: user.email,
            requestId: res.locals.requestId as string,
          },
        });
      }
    });

    return sendSuccess(res, null, 'Password updated. Other active sessions have been revoked.');
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', loginRateLimiter, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });

    if (user && user.accountStatus === AccountStatus.ACTIVE) {
      const rawToken = generateOpaqueToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: sha256Hex(rawToken),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const resetLink = `${env.APP_URL}/reset-password?token=${rawToken}`;
      if (user.organizationId) {
        await sendTransactionalEmail({
          organizationId: user.organizationId,
          eventType: 'PASSWORD_RESET',
          recipient: user.email,
          templateName: 'password_reset',
          subject: 'EnterpriseX Password Reset Request',
          htmlContent: `<p>Hello ${user.fullName},</p><p>Click <a href="${resetLink}">here</a> to reset your password. This link expires in 1 hour.</p>`,
          relatedRecordId: user.id,
        });
      }
    }

    return sendSuccess(
      res,
      null,
      'If an active account exists for that email, a password reset link has been sent.'
    );
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', async (req, res, next) => {
  try {
    const schema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(8, 'Password must be at least 8 characters.'),
    });
    const body = schema.parse(req.body);
    const tokenHash = sha256Hex(body.token);

    const record = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Reset token is invalid or expired.');
    }

    const newHash = await bcrypt.hash(body.newPassword, 10);
    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash: newHash },
      });
      await tx.refreshSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    return sendSuccess(res, null, 'Password has been reset successfully. You may now sign in.');
  } catch (err) {
    next(err);
  }
});

authRouter.get('/activate-account', async (req, res, next) => {
  try {
    const token = String(req.query.token || '');
    if (!token) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Activation token is required.');
    }
    const inv = await prisma.staffInvitation.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            organization: { select: { name: true, code: true, lifecycleStatus: true } },
          },
        },
      },
    });
    if (!inv || inv.status !== InvitationStatus.PENDING || inv.expiresAt < new Date()) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invitation link is invalid or expired.');
    }
    if (inv.user.organization?.lifecycleStatus === 'SUSPENDED') {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Your organization account is currently suspended. Please contact your organization administrator or EnterpriseX support.'
      );
    }
    return sendSuccess(res, {
      fullName: inv.user.fullName,
      email: inv.user.email,
      companyName: inv.user.organization?.name ?? null,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/activate-account', async (req, res, next) => {
  try {
    const schema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(8, 'Password must be at least 8 characters.'),
    });
    const body = schema.parse(req.body);
    const inv = await prisma.staffInvitation.findUnique({
      where: { tokenHash: sha256Hex(body.token) },
      include: {
        user: {
          include: {
            organization: { select: { id: true, name: true, lifecycleStatus: true } },
          },
        },
      },
    });
    if (!inv || inv.status !== InvitationStatus.PENDING || inv.expiresAt < new Date()) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invitation link is invalid or expired.');
    }
    if (inv.user.organization?.lifecycleStatus === 'SUSPENDED') {
      throw new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Your organization account is currently suspended. Please contact your organization administrator or EnterpriseX support.'
      );
    }

    const passwordHash = await bcrypt.hash(body.newPassword, 10);
    await prisma.$transaction(async (tx) => {
      await tx.staffInvitation.update({
        where: { id: inv.id },
        data: { status: InvitationStatus.ACCEPTED, acceptedAt: new Date() },
      });
      await tx.user.update({
        where: { id: inv.userId },
        data: {
          passwordHash,
          invitationStatus: InvitationStatus.ACCEPTED,
          accountStatus: AccountStatus.ACTIVE,
        },
      });
      if (
        inv.user.organizationId &&
        inv.user.organization?.lifecycleStatus === 'PENDING_ACTIVATION'
      ) {
        await tx.organization.update({
          where: { id: inv.user.organizationId },
          data: {
            lifecycleStatus: 'ACTIVE',
            activationDate: new Date(),
          },
        });
        await tx.platformAuditEvent.create({
          data: {
            actorUserId: inv.userId,
            actorEmail: inv.user.email,
            organizationId: inv.user.organizationId,
            action: 'ORGANIZATION_ACTIVATED',
            entityType: 'Organization',
            entityReference: inv.user.organization.name,
            requestId: res.locals.requestId as string,
          },
        });
      }
    });

    return sendSuccess(res, null, 'Account activated successfully. Please sign in.');
  } catch (err) {
    next(err);
  }
});
