import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { sendTransactionalEmail } from './brevo';
import { env } from '../config/env';

let timer: NodeJS.Timeout | null = null;
let isProcessing = false;

export async function processPendingOutboxEvents(): Promise<number> {
  if (isProcessing) return 0;
  isProcessing = true;
  let processedCount = 0;

  try {
    const events = await prisma.outboxEvent.findMany({
      where: { status: 'PENDING', attempts: { lt: 5 } },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });

    for (const evt of events) {
      try {
        const payload = evt.payloadJson as Record<string, unknown>;
        if (evt.eventType === 'SEND_EMAIL' && typeof payload.recipient === 'string') {
          await sendTransactionalEmail({
            organizationId: evt.organizationId,
            eventType: String(payload.emailEventType ?? evt.eventType),
            recipient: payload.recipient,
            templateName: String(payload.templateName ?? 'generic'),
            subject: String(payload.subject ?? 'EnterpriseX Notification'),
            htmlContent: String(payload.htmlContent ?? '<p>EnterpriseX Notification</p>'),
            relatedRecordId: evt.aggregateId,
          });
        }

        await prisma.outboxEvent.update({
          where: { id: evt.id },
          data: {
            status: 'PROCESSED',
            processedAt: new Date(),
            attempts: { increment: 1 },
          },
        });
        processedCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Worker processing error';
        await prisma.outboxEvent.update({
          where: { id: evt.id },
          data: {
            attempts: { increment: 1 },
            lastError: msg.slice(0, 250),
            status: evt.attempts + 1 >= 5 ? 'FAILED' : 'PENDING',
          },
        });
      }
    }
  } catch (err) {
    logger.warn({ err }, 'Outbox polling cycle failed');
  } finally {
    isProcessing = false;
  }

  return processedCount;
}

export function startEmbeddedOutboxWorker() {
  if (env.WORKER_MODE === 'disabled' || env.NODE_ENV === 'test') return;
  if (timer) return;
  timer = setInterval(() => {
    void processPendingOutboxEvents();
  }, 15000);
  logger.info('Embedded PostgreSQL outbox worker started');
}

export function stopEmbeddedOutboxWorker() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
