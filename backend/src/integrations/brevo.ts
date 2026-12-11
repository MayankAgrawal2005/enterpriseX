import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { EmailDeliveryStatus } from '@prisma/client';

export interface SendEmailInput {
  organizationId: string;
  requestedByUserId?: string;
  eventType: string;
  recipient: string;
  templateName: string;
  subject: string;
  htmlContent: string;
  relatedRecordId?: string;
  deliveryLogId?: string;
  idempotencyKey?: string;
  attachments?: Array<{ name: string; content: string }>;
}

export async function sendTransactionalEmail(input: SendEmailInput): Promise<{
  status: EmailDeliveryStatus;
  messageId?: string;
  error?: string;
}> {
  const log = input.deliveryLogId
    ? await prisma.emailDeliveryLog.findFirst({
        where: { id: input.deliveryLogId, organizationId: input.organizationId },
      })
    : input.idempotencyKey
      ? await prisma.emailDeliveryLog.upsert({
          where: {
            organizationId_idempotencyKey: {
              organizationId: input.organizationId,
              idempotencyKey: input.idempotencyKey,
            },
          },
          create: {
            organizationId: input.organizationId,
            requestedByUserId: input.requestedByUserId,
            idempotencyKey: input.idempotencyKey,
            eventType: input.eventType,
            recipient: input.recipient,
            templateName: input.templateName,
            relatedRecordId: input.relatedRecordId,
            provider: 'brevo',
            status: EmailDeliveryStatus.QUEUED,
            attempts: 0,
          },
          update: {},
        })
      : await prisma.emailDeliveryLog.create({
        data: {
          organizationId: input.organizationId,
          requestedByUserId: input.requestedByUserId,
          eventType: input.eventType,
          recipient: input.recipient,
          templateName: input.templateName,
          relatedRecordId: input.relatedRecordId,
          provider: 'brevo',
          status: EmailDeliveryStatus.QUEUED,
          attempts: 0,
        },
      });
  if (!log) throw new Error('Email delivery record was not found for this organization.');
  if (log.status === EmailDeliveryStatus.ACCEPTED || log.status === EmailDeliveryStatus.DELIVERED) {
    return { status: log.status, messageId: log.providerMessageId ?? undefined };
  }
  if (log.status === EmailDeliveryStatus.SENDING) {
    return { status: log.status, error: 'Email delivery outcome is uncertain; verify before retrying.' };
  }

  if (!env.BREVO_API_KEY) {
    await prisma.emailDeliveryLog.update({
      where: { id: log.id },
      data: {
        status: EmailDeliveryStatus.FAILED,
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
        sanitizedError: 'BREVO_API_KEY is not configured.',
      },
    });
    return { status: EmailDeliveryStatus.FAILED, error: 'Email provider is not configured.' };
  }

  try {
    await prisma.emailDeliveryLog.update({
      where: { id: log.id },
      data: {
        status: EmailDeliveryStatus.SENDING,
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
      },
    });

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: env.EMAIL_FROM_NAME, email: env.EMAIL_FROM },
        to: [{ email: input.recipient }],
        subject: input.subject,
        htmlContent: input.htmlContent,
        ...(input.attachments?.length
          ? { attachment: input.attachments.map(({ name, content }) => ({ name, content })) }
          : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const errText = `Brevo HTTP ${response.status}`;
      await prisma.emailDeliveryLog.update({
        where: { id: log.id },
        data: { status: EmailDeliveryStatus.FAILED, sanitizedError: errText },
      });
      return { status: EmailDeliveryStatus.FAILED, error: errText };
    }

    const body = (await response.json()) as { messageId?: string };
    await prisma.emailDeliveryLog.update({
      where: { id: log.id },
      data: {
        status: EmailDeliveryStatus.ACCEPTED,
        providerMessageId: body.messageId ?? null,
      },
    });
    return { status: EmailDeliveryStatus.ACCEPTED, messageId: body.messageId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Email request failed';
    await prisma.emailDeliveryLog.update({
      where: { id: log.id },
      data: { status: EmailDeliveryStatus.SENDING, sanitizedError: msg.slice(0, 200) },
    });
    return { status: EmailDeliveryStatus.SENDING, error: 'Email delivery outcome is uncertain; verify before retrying.' };
  }
}

export async function sendPlatformEmail(input: {
  recipient: string;
  subject: string;
  htmlContent: string;
}): Promise<{ status: EmailDeliveryStatus; messageId?: string; error?: string }> {
  if (!env.BREVO_API_KEY) {
    return { status: EmailDeliveryStatus.FAILED, error: 'Email provider is not configured.' };
  }
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: env.EMAIL_FROM_NAME, email: env.EMAIL_FROM },
        to: [{ email: input.recipient }],
        subject: input.subject,
        htmlContent: input.htmlContent,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      return { status: EmailDeliveryStatus.FAILED, error: `Brevo HTTP ${response.status}` };
    }
    const body = (await response.json()) as { messageId?: string };
    return { status: EmailDeliveryStatus.ACCEPTED, messageId: body.messageId };
  } catch {
    return { status: EmailDeliveryStatus.FAILED, error: 'Email provider is temporarily unavailable.' };
  }
}
