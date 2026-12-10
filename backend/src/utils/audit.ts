import { Prisma } from '@prisma/client';

const SENSITIVE_KEYS = ['password', 'passwordHash', 'token', 'secret', 'bankAccountEncrypted'];

function redactObject(obj: unknown): Prisma.InputJsonValue | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.some((sk) => k.toLowerCase().includes(sk.toLowerCase()))) {
      copy[k] = '[REDACTED]';
    } else {
      copy[k] = v;
    }
  }
  return copy as Prisma.InputJsonValue;
}

export async function recordAuditEvent(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    actorUserId?: string;
    actorRole?: string;
    action: string;
    module: string;
    entityType: string;
    entityId?: string;
    entityReference?: string;
    previousValues?: unknown;
    newValues?: unknown;
    reason?: string;
    requestId: string;
  }
) {
  return tx.auditEvent.create({
    data: {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: params.action,
      module: params.module,
      entityType: params.entityType,
      entityId: params.entityId,
      entityReference: params.entityReference,
      previousValues: redactObject(params.previousValues),
      newValues: redactObject(params.newValues),
      reason: params.reason,
      requestId: params.requestId,
    },
  });
}

export async function createOutboxEvent(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  }
) {
  return tx.outboxEvent.create({
    data: {
      organizationId: params.organizationId,
      eventType: params.eventType,
      aggregateType: params.aggregateType,
      aggregateId: params.aggregateId,
      payloadJson: params.payload as Prisma.InputJsonValue,
      status: 'PENDING',
    },
  });
}

export async function createNotification(
  tx: Prisma.TransactionClient,
  params: {
    organizationId: string;
    userId: string;
    title: string;
    message: string;
    type: string;
    entityType?: string;
    entityId?: string;
    actionLink?: string;
  }
) {
  return tx.notification.create({
    data: {
      organizationId: params.organizationId,
      userId: params.userId,
      title: params.title,
      message: params.message,
      type: params.type,
      entityType: params.entityType,
      entityId: params.entityId,
      actionLink: params.actionLink,
    },
  });
}
