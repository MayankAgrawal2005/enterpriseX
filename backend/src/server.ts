import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { disconnectPrisma } from './config/prisma';
import { closeRedis } from './config/redis';
import {
  startEmbeddedOutboxWorker,
  stopEmbeddedOutboxWorker,
} from './integrations/outboxWorker';

const app = createApp();

const server = app.listen(env.PORT, '0.0.0.0', () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'EnterpriseX Backend API listening');
  startEmbeddedOutboxWorker();
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down EnterpriseX Backend');
  stopEmbeddedOutboxWorker();
  server.close(async () => {
    await closeRedis();
    await disconnectPrisma();
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
