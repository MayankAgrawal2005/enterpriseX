import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { AppError } from '../utils/errors';
import { logger } from '../config/logger';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const requestId = (res.locals.requestId as string) || 'unknown';

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      },
      requestId,
    });
  }

  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of err.issues) {
      const path = issue.path.join('.') || 'body';
      fieldErrors[path] = issue.message;
    }
    return res.status(422).json({
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Validation failed. Please check the highlighted fields.',
        fieldErrors,
      },
      requestId,
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        error: {
          code: ERROR_CODES.CONFLICT,
          message: 'A record with the same unique identifier already exists.',
        },
        requestId,
      });
    }
    if (err.code === 'P2003' || err.code === 'P2014') {
      return res.status(409).json({
        success: false,
        error: {
          code: ERROR_CODES.RECORD_IN_USE,
          message: 'This record is being used by existing transactions and cannot be deleted.',
        },
        requestId,
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        success: false,
        error: {
          code: ERROR_CODES.NOT_FOUND,
          message: 'The requested record was not found.',
        },
        requestId,
      });
    }
    if (err.code === 'P2028') {
      logger.error({ code: err.code, requestId, path: req.path }, 'Database transaction timeout');
      return res.status(503).json({
        success: false,
        error: {
          code: 'TRANSACTION_TIMEOUT',
          message: 'The operation could not be completed in time and was safely rolled back. Please try again.',
        },
        requestId,
      });
    }
  }

  logger.error({ err, requestId, path: req.path }, 'Unhandled application error');

  return res.status(500).json({
    success: false,
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected error occurred. Please try again later.',
    },
    requestId,
  });
}
