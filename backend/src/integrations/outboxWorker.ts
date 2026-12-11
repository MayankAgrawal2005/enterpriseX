import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { sendTransactionalEmail } from './brevo';
import { env } from '../config/env';
import { generatePurchaseOrderPdf } from '../utils/purchaseOrderPdf';
import { EmailDeliveryStatus, Prisma, PurchaseOrderStatus } from '@prisma/client';

let timer: NodeJS.Timeout | null = null;
let isProcessing = false;
const MAX_ATTEMPTS = 5;
const CLAIM_LEASE_MS = 10 * 60 * 1000;

async function updateClaimedEvent(
  eventId: string,
  claimAt: Date,
  data: Prisma.OutboxEventUpdateManyMutationInput
) {
  return prisma.outboxEvent.updateMany({
    where: { id: eventId, status: 'PROCESSING', lockedAt: claimAt },
    data,
  });
}

async function retryOrFailEvent(eventId: string, attemptsSoFar: number, claimAt: Date, lastError: string) {
  const attempts = attemptsSoFar + 1;
  const exhausted = attempts >= MAX_ATTEMPTS;
  return updateClaimedEvent(eventId, claimAt, {
    attempts,
    lastError,
    status: exhausted ? 'FAILED' : 'PENDING',
    lockedAt: null,
    processedAt: exhausted ? new Date() : null,
  });
}

async function recoverExpiredClaims() {
  const expiredBefore = new Date(Date.now() - CLAIM_LEASE_MS);
  const expiredEvents = await prisma.outboxEvent.findMany({
    where: { status: 'PROCESSING', lockedAt: { lt: expiredBefore } },
    select: { id: true, organizationId: true, eventType: true, payloadJson: true },
  });

  for (const evt of expiredEvents) {
    const payload = evt.payloadJson as Record<string, unknown>;
    const deliveryLog = evt.eventType === 'SEND_EMAIL'
      ? typeof payload.deliveryLogId === 'string'
        ? await prisma.emailDeliveryLog.findFirst({
            where: { id: payload.deliveryLogId, organizationId: evt.organizationId },
          })
        : await prisma.emailDeliveryLog.findFirst({
            where: { organizationId: evt.organizationId, idempotencyKey: `outbox:${evt.id}` },
          })
      : null;
    const accepted = deliveryLog?.status === EmailDeliveryStatus.ACCEPTED ||
      deliveryLog?.status === EmailDeliveryStatus.DELIVERED;
    const now = new Date();
    const recovered = await prisma.outboxEvent.updateMany({
      where: { id: evt.id, status: 'PROCESSING', lockedAt: { lt: expiredBefore } },
      data: {
        status: accepted ? 'PROCESSED' : 'FAILED',
        attempts: { increment: 1 },
        lastError: accepted ? null : 'Worker claim expired; verify delivery before retrying.',
        lockedAt: null,
        processedAt: now,
      },
    });
    if (recovered.count !== 1) continue;

    if (deliveryLog?.status === EmailDeliveryStatus.SENDING) {
      await prisma.emailDeliveryLog.updateMany({
        where: { id: deliveryLog.id, organizationId: evt.organizationId, status: EmailDeliveryStatus.SENDING },
        data: {
          status: EmailDeliveryStatus.FAILED,
          sanitizedError: 'Worker claim expired; delivery outcome is uncertain. Verify provider delivery before retrying.',
        },
      });
    }
    if (!accepted) {
      logger.warn({ eventId: evt.id }, 'Outbox claim expired; delivery requires review before retry');
    }
  }
}

export async function processPendingOutboxEvents(): Promise<number> {
  if (isProcessing) return 0;
  isProcessing = true;
  let processedCount = 0;

  try {
    await recoverExpiredClaims();
    const events = await prisma.outboxEvent.findMany({
      where: { status: 'PENDING', attempts: { lt: MAX_ATTEMPTS } },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });

    for (const evt of events) {
      const claimAt = new Date();
      const claim = await prisma.outboxEvent.updateMany({
        where: { id: evt.id, status: 'PENDING', attempts: { lt: MAX_ATTEMPTS } },
        data: { status: 'PROCESSING', lockedAt: claimAt },
      });
      if (claim.count !== 1) continue;

      try {
        const payload = evt.payloadJson as Record<string, unknown>;
        if (evt.eventType === 'SEND_EMAIL' && payload.emailEventType === 'PURCHASE_ORDER_ISSUED') {
          await updateClaimedEvent(evt.id, claimAt, {
            status: 'CANCELLED',
            processedAt: new Date(),
            lastError: 'Automatic purchase order email suppressed; explicit confirmation is required.',
            lockedAt: null,
          });
          continue;
        }

        if (evt.eventType === 'SEND_EMAIL' && payload.emailEventType === 'PURCHASE_ORDER_EMAIL') {
          const deliveryLogId = typeof payload.deliveryLogId === 'string' ? payload.deliveryLogId : '';
          const deliveryLog = await prisma.emailDeliveryLog.findFirst({
            where: {
              id: deliveryLogId,
              organizationId: evt.organizationId,
              relatedRecordId: evt.aggregateId,
              eventType: 'PURCHASE_ORDER_EMAIL',
            },
          });
          if (!deliveryLog) throw new Error('Purchase order email delivery record not found.');
          if (deliveryLog.status === EmailDeliveryStatus.ACCEPTED || deliveryLog.status === EmailDeliveryStatus.DELIVERED) {
            const completed = await updateClaimedEvent(evt.id, claimAt, {
              status: 'PROCESSED',
              processedAt: new Date(),
              attempts: evt.attempts + 1,
              lastError: null,
              lockedAt: null,
            });
            if (completed.count === 1) processedCount++;
            continue;
          }

          const po = await prisma.purchaseOrder.findFirst({
            where: {
              id: evt.aggregateId,
              organizationId: evt.organizationId,
              status: PurchaseOrderStatus.ISSUED,
            },
            include: {
              organization: true,
              vendor: true,
              warehouse: true,
              requisition: { select: { requisitionNumber: true } },
              lines: { include: { product: true, variant: true } },
            },
          });
          if (!po) throw new Error('Only an issued purchase order can be emailed.');
          if (!po.vendor.email || po.vendor.email.toLowerCase() !== deliveryLog.recipient.toLowerCase()) {
            await prisma.emailDeliveryLog.update({
              where: { id: deliveryLog.id },
              data: {
                status: EmailDeliveryStatus.FAILED,
                sanitizedError: 'Vendor email changed after confirmation. Confirm the current address and resend.',
              },
            });
            await updateClaimedEvent(evt.id, claimAt, {
              status: 'FAILED',
              processedAt: new Date(),
              attempts: evt.attempts + 1,
              lastError: 'Confirmed vendor recipient no longer matches the current vendor email.',
              lockedAt: null,
            });
            continue;
          }

          const pdf = await generatePurchaseOrderPdf(po);
          const result = await sendTransactionalEmail({
            organizationId: evt.organizationId,
            eventType: 'PURCHASE_ORDER_EMAIL',
            recipient: deliveryLog.recipient,
            templateName: 'purchase_order',
            subject: String(payload.subject ?? `Purchase Order ${po.poNumber}`),
            htmlContent: String(payload.htmlContent ?? ''),
            relatedRecordId: evt.aggregateId,
            deliveryLogId: deliveryLog.id,
            attachments: [{ name: `${po.poNumber}.pdf`, content: pdf.toString('base64') }],
          });
          if (result.status === EmailDeliveryStatus.FAILED) {
            await retryOrFailEvent(evt.id, evt.attempts, claimAt, 'Purchase order email delivery failed.');
            continue;
          }
          if (result.status !== EmailDeliveryStatus.ACCEPTED && result.status !== EmailDeliveryStatus.DELIVERED) {
            await updateClaimedEvent(evt.id, claimAt, {
              status: 'FAILED',
              processedAt: new Date(),
              attempts: evt.attempts + 1,
              lastError: 'Email delivery outcome is uncertain; verify provider delivery before retrying.',
              lockedAt: null,
            });
            await prisma.emailDeliveryLog.updateMany({
              where: { id: deliveryLog.id, organizationId: evt.organizationId, status: EmailDeliveryStatus.SENDING },
              data: {
                status: EmailDeliveryStatus.FAILED,
                sanitizedError: 'Email delivery outcome is uncertain; verify provider delivery before retrying.',
              },
            });
            continue;
          }

          const completed = await updateClaimedEvent(evt.id, claimAt, {
            status: 'PROCESSED',
            processedAt: new Date(),
            attempts: evt.attempts + 1,
            lastError: null,
            lockedAt: null,
          });
          if (completed.count === 1) processedCount++;
          continue;
        }

        if (evt.eventType === 'SEND_EMAIL' && typeof payload.recipient === 'string') {
          const result = await sendTransactionalEmail({
            organizationId: evt.organizationId,
            eventType: String(payload.emailEventType ?? evt.eventType),
            recipient: payload.recipient,
            templateName: String(payload.templateName ?? 'generic'),
            subject: String(payload.subject ?? 'EnterpriseX Notification'),
            htmlContent: String(payload.htmlContent ?? '<p>EnterpriseX Notification</p>'),
            relatedRecordId: evt.aggregateId,
            idempotencyKey: `outbox:${evt.id}`,
          });
          if (result.status === EmailDeliveryStatus.FAILED) {
            await retryOrFailEvent(evt.id, evt.attempts, claimAt, 'Email delivery failed.');
            continue;
          }
          if (result.status !== EmailDeliveryStatus.ACCEPTED && result.status !== EmailDeliveryStatus.DELIVERED) {
            await updateClaimedEvent(evt.id, claimAt, {
              status: 'FAILED',
              processedAt: new Date(),
              attempts: evt.attempts + 1,
              lastError: 'Email delivery outcome is uncertain; verify provider delivery before retrying.',
              lockedAt: null,
            });
            await prisma.emailDeliveryLog.updateMany({
              where: {
                organizationId: evt.organizationId,
                idempotencyKey: `outbox:${evt.id}`,
                status: EmailDeliveryStatus.SENDING,
              },
              data: {
                status: EmailDeliveryStatus.FAILED,
                sanitizedError: 'Email delivery outcome is uncertain; verify provider delivery before retrying.',
              },
            });
            continue;
          }
        }

        const completed = await updateClaimedEvent(evt.id, claimAt, {
          status: 'PROCESSED',
          processedAt: new Date(),
          attempts: evt.attempts + 1,
          lastError: null,
          lockedAt: null,
        });
        if (completed.count === 1) processedCount++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Worker processing error';
        await retryOrFailEvent(evt.id, evt.attempts, claimAt, msg.slice(0, 250));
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
