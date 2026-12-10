import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const existing = req.headers['x-request-id'];
  const requestId = typeof existing === 'string' && existing.length > 0 ? existing : uuidv4();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
