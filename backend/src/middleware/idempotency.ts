import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/prisma';

export async function idempotencyMiddleware(req: Request, res: Response, next: NextFunction) {
  const key = req.headers['idempotency-key'];
  if (!key || typeof key !== 'string' || !req.auth) {
    return next();
  }

  const existing = await prisma.idempotencyRecord.findUnique({
    where: {
      organizationId_key_method_path: {
        organizationId: req.auth.organizationId,
        key,
        method: req.method,
        path: req.path,
      },
    },
  });

  if (existing) {
    return res.status(existing.statusCode).json(existing.responseBody);
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 200 && res.statusCode < 300 && req.auth) {
      prisma.idempotencyRecord
        .create({
          data: {
            organizationId: req.auth.organizationId,
            key,
            method: req.method,
            path: req.path,
            statusCode: res.statusCode,
            responseBody: body as object,
          },
        })
        .catch(() => {});
    }
    return originalJson(body);
  }) as typeof res.json;

  next();
}
