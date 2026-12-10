import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';
import { isRedisHealthy } from './config/redis';
import { requestIdMiddleware } from './middleware/requestId';
import { errorHandler } from './middleware/errorHandler';
import { idempotencyMiddleware } from './middleware/idempotency';
import { openApiSpec } from './openapi';
import { authRouter } from './modules/auth/auth.routes';
import { adminRouter } from './modules/admin/admin.routes';
import { masterRouter } from './modules/master/master.routes';
import { approvalRouter } from './modules/approvals/approval.routes';
import { procurementRouter } from './modules/procurement/procurement.routes';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { salesRouter } from './modules/sales/sales.routes';
import { financeRouter } from './modules/finance/finance.routes';
import { publicPaymentRouter } from './modules/payments/publicPayment.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { aiRouter } from './modules/ai/ai.routes';
import { documentsRouter } from './modules/documents/documents.routes';
import { publicRegistrationRouter } from './modules/platform/publicRegistration.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { authenticate, requireOrgScope } from './middleware/auth';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(cookieParser(env.COOKIE_SECRET));

  if (env.NODE_ENV !== 'test') {
    app.use(pinoHttp({ logger }));
  }

  // Raw body required for Razorpay webhook signature verification
  app.use('/api/v1/webhooks/razorpay', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  // Health endpoints
  app.get('/health/live', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'enterprisex-backend' });
  });

  app.get('/health/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      const redisOk = await isRedisHealthy();
      res.status(200).json({
        status: 'ready',
        database: 'connected',
        redis: redisOk ? 'connected' : 'degraded',
      });
    } catch {
      res.status(503).json({ status: 'not_ready', database: 'disconnected' });
    }
  });

  app.get('/metrics', async (_req, res) => {
    res.setHeader('Content-Type', 'text/plain');
    res.send(`enterprisex_uptime_seconds ${Math.floor(process.uptime())}\n`);
  });

  // Swagger API Docs
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.get('/api/openapi.json', (_req, res) => res.json(openApiSpec));

  // Public & Webhook routes
  app.use('/api/v1/public', publicRegistrationRouter);
  app.use('/api/v1', publicPaymentRouter);

  // Authenticated API v1 routes
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', idempotencyMiddleware);
  app.use('/api/v1/platform', platformRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/master', authenticate, requireOrgScope, masterRouter);
  app.use('/api/v1/approvals', authenticate, requireOrgScope, approvalRouter);
  app.use('/api/v1/procurement', authenticate, requireOrgScope, procurementRouter);
  app.use('/api/v1/inventory', authenticate, requireOrgScope, inventoryRouter);
  app.use('/api/v1/sales', authenticate, requireOrgScope, salesRouter);
  app.use('/api/v1/finance', authenticate, requireOrgScope, financeRouter);
  app.use('/api/v1/notifications', authenticate, requireOrgScope, notificationsRouter);
  app.use('/api/v1/reports', authenticate, requireOrgScope, reportsRouter);
  app.use('/api/v1/ai', authenticate, requireOrgScope, aiRouter);
  app.use('/api/v1/documents', authenticate, requireOrgScope, documentsRouter);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API route not found.' },
      requestId: res.locals.requestId,
    });
  });

  app.use(errorHandler);
  return app;
}
