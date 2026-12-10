import { Response } from 'express';
import { ErrorCode } from '@enterprisex/shared';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode | string;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    statusCode: number,
    code: ErrorCode | string,
    message: string,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.fieldErrors = fieldErrors;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'Operation completed successfully.',
  statusCode = 200
) {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
    requestId: (res.locals.requestId as string) || 'unknown',
  });
}

export function sendPaginated<T>(
  res: Response,
  items: T[],
  totalRecords: number,
  currentPage: number,
  pageSize: number,
  message = 'Data retrieved successfully.'
) {
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  return sendSuccess(
    res,
    {
      items,
      totalRecords,
      currentPage,
      pageSize,
      totalPages,
    },
    message,
    200
  );
}
