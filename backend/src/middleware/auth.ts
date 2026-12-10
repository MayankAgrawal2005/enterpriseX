import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { UserRole, AccountStatusEnum, ERROR_CODES } from '@enterprisex/shared';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';

export interface AuthContext {
  userId: string;
  organizationId: string;
  isPlatformAdmin: boolean;
  role: UserRole;
  email: string;
  fullName: string;
  employeeCode: string;
  primaryBranchId: string | null;
  primaryDepartmentId: string | null;
  approvalLimitPaise: number | null;
  branchIds: string[];
  departmentIds: string[];
  warehouseIds: string[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const cookieToken = req.cookies?.access_token as string | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    const token = cookieToken || bearerToken;

    if (!token) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.');
    }

    let payload: { sub: string; orgId?: string | null; role: UserRole };
    try {
      payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as {
        sub: string;
        orgId?: string | null;
        role: UserRole;
      };
    } catch {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Session expired or invalid.');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        organization: { select: { id: true, lifecycleStatus: true } },
        branchAccess: { select: { branchId: true } },
        departmentAccess: { select: { departmentId: true } },
        warehouseAccess: { select: { warehouseId: true } },
      },
    });

    if (!user || user.accountStatus !== AccountStatusEnum.ACTIVE) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Account is inactive or unavailable.');
    }

    const isPlatformAdmin = user.role === 'PLATFORM_SUPER_ADMIN';
    if (!isPlatformAdmin) {
      if (!user.organizationId || !user.organization) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Organization context is missing.');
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
    }

    req.auth = {
      userId: user.id,
      organizationId: user.organizationId ?? '',
      isPlatformAdmin,
      role: user.role as UserRole,
      email: user.email,
      fullName: user.fullName,
      employeeCode: user.employeeCode,
      primaryBranchId: user.primaryBranchId,
      primaryDepartmentId: user.primaryDepartmentId,
      approvalLimitPaise: user.approvalLimitPaise,
      branchIds: user.branchAccess.map((b) => b.branchId),
      departmentIds: user.departmentAccess.map((d) => d.departmentId),
      warehouseIds: user.warehouseAccess.map((w) => w.warehouseId),
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.'));
    }
    if (!allowedRoles.includes(req.auth.role)) {
      return next(
        new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'You do not have permission to perform this action.'
        )
      );
    }
    next();
  };
}

export function requirePlatformAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.'));
  }
  if (req.auth.role !== 'PLATFORM_SUPER_ADMIN' || !req.auth.isPlatformAdmin) {
    return next(
      new AppError(403, ERROR_CODES.FORBIDDEN, 'Platform Super Administrator access required.')
    );
  }
  next();
}

export function requireOrgScope(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required.'));
  }
  if (req.auth.role === 'PLATFORM_SUPER_ADMIN' || !req.auth.organizationId) {
    return next(
      new AppError(
        403,
        ERROR_CODES.FORBIDDEN,
        'Organization membership is required to access tenant business endpoints.'
      )
    );
  }
  next();
}

export function assertWarehouseAccess(auth: AuthContext, warehouseId: string) {
  if (auth.role === 'ERP_ADMIN' || auth.role === 'DEPARTMENT_MANAGER') return;
  if (auth.role === 'WAREHOUSE_OPERATOR' && !auth.warehouseIds.includes(warehouseId)) {
    throw new AppError(
      403,
      ERROR_CODES.WAREHOUSE_ACCESS_DENIED,
      'You do not have access to this warehouse.'
    );
  }
}
