import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  FinancialPeriodStatus,
  JournalStatus,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  SalesInvoiceStatus,
} from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { AppError, sendSuccess } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import {
  fetchRazorpayTestOrder,
  fetchRazorpayTestPayment,
  getRazorpayTestKeyId,
  isRazorpayConfigured,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../../integrations/razorpay';

export const publicPaymentRouter = Router();

publicPaymentRouter.get('/public/pay/:token', async (req, res, next) => {
  try {
    const link = await prisma.paymentLink.findUnique({
      where: { token: String(req.params.token) },
      include: {
        salesInvoice: {
          select: {
            invoiceNumber: true,
            outstandingPaise: true,
            organization: { select: { name: true } },
            customer: { select: { name: true, email: true, phone: true } },
          },
        },
      },
    });
    if (!link) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment link not found.');

    const now = new Date();
    const status =
      link.salesInvoice.outstandingPaise <= 0
        ? 'PAID'
        : link.status === 'ACTIVE' && link.expiresAt <= now
          ? 'EXPIRED'
          : link.status === 'ACTIVE' && link.amountPaise > link.salesInvoice.outstandingPaise
            ? 'CANCELLED'
          : link.status;
    const canPay =
      status === 'ACTIVE' &&
      link.expiresAt > now &&
      link.amountPaise <= link.salesInvoice.outstandingPaise &&
      Boolean(link.razorpayOrderId && !link.razorpayOrderId.startsWith('order_mock_')) &&
      isRazorpayConfigured();

    return sendSuccess(res, {
      organizationName: link.salesInvoice.organization.name,
      customerName: link.salesInvoice.customer.name,
      customerEmail: link.salesInvoice.customer.email,
      customerPhone: link.salesInvoice.customer.phone,
      invoiceNumber: link.salesInvoice.invoiceNumber,
      payableAmountPaise: link.amountPaise,
      razorpayOrderId: link.razorpayOrderId,
      razorpayKeyId: canPay ? getRazorpayTestKeyId() : null,
      status,
      canPay,
      expiresAt: link.expiresAt,
      testMode: true,
    });
  } catch (err) {
    next(err);
  }
});

publicPaymentRouter.post('/public/pay/:token/verify', async (req, res, next) => {
  try {
    const body = z
      .object({
        razorpay_order_id: z.string().min(1),
        razorpay_payment_id: z.string().min(1),
        razorpay_signature: z.string().min(1),
      })
      .parse(req.body);

    const link = await prisma.paymentLink.findUnique({
      where: { token: String(req.params.token) },
      include: { salesInvoice: true },
    });
    if (!link) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment link not found.');
    if (!link.razorpayOrderId || link.razorpayOrderId !== body.razorpay_order_id) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Order ID mismatch.');
    }

    const validSignature = verifyRazorpayPaymentSignature({
      orderId: body.razorpay_order_id,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
    });
    if (!validSignature) {
      throw new AppError(400, ERROR_CODES.UNAUTHORIZED, 'Invalid Razorpay payment signature.');
    }

    await verifyCapturedPayment(link, body.razorpay_payment_id);
    const result = await prisma.$transaction(
      (tx) => recordVerifiedGatewayCapture(tx, link.id, body.razorpay_payment_id),
      { maxWait: 10000, timeout: 20000 }
    );
    return sendSuccess(
      res,
      { status: 'PAID', duplicate: result.duplicate },
      result.duplicate ? 'Payment was already recorded.' : 'Payment verified and recorded.'
    );
  } catch (err) {
    next(err);
  }
});

publicPaymentRouter.post('/webhooks/razorpay', async (req, res, next) => {
  try {
    const signature = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = req.body as Buffer;
    if (!Buffer.isBuffer(rawBody) || !verifyRazorpayWebhookSignature(rawBody, signature)) {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Invalid webhook signature.');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid Razorpay webhook payload.');
    }
    const parsedEvent = z
      .object({
        id: z.string().optional(),
        event: z.string().min(1),
        payload: z
          .object({
            payment: z
              .object({
                entity: z
                  .object({
                    id: z.string().min(1),
                    order_id: z.string().min(1),
                    amount: z.number().int().nonnegative(),
                    currency: z.string().length(3),
                  })
                  .passthrough()
                  .optional(),
              })
              .passthrough()
              .optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough()
      .safeParse(payload);
    if (!parsedEvent.success) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid Razorpay webhook payload.');
    }

    const headerEventId = req.headers['x-razorpay-event-id'];
    const eventId = parsedEvent.data.id || (Array.isArray(headerEventId) ? headerEventId[0] : headerEventId);
    if (!eventId) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Missing webhook event ID.');
    }

    const event = parsedEvent.data;
    const paymentEntity =
      event.event === 'payment.captured' ? event.payload?.payment?.entity : undefined;
    const link = paymentEntity
      ? await prisma.paymentLink.findUnique({
          where: { razorpayOrderId: paymentEntity.order_id },
          include: { salesInvoice: true },
        })
      : null;

    if (link && paymentEntity) {
      if (
        paymentEntity.amount !== link.amountPaise ||
        paymentEntity.currency !== 'INR' ||
        paymentEntity.order_id !== link.razorpayOrderId
      ) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Payment amount or currency mismatch.');
      }
      await verifyCapturedPayment(link, paymentEntity.id);
    }

    const result = await prisma.$transaction(async (tx) => {
      const alreadySeen = await tx.paymentProviderEvent.findUnique({
        where: { providerEventId: eventId },
      });

      const captureResult =
        link && paymentEntity
          ? await recordVerifiedGatewayCapture(tx, link.id, paymentEntity.id)
          : { duplicate: false };

      if (!alreadySeen) {
        await tx.paymentProviderEvent.create({
          data: {
            provider: 'razorpay',
            providerEventId: eventId,
            eventType: event.event,
            payloadJson: payload as Prisma.InputJsonValue,
          },
        });
      }

      return { duplicate: Boolean(alreadySeen) || captureResult.duplicate };
    }, { maxWait: 10000, timeout: 20000 });

    return sendSuccess(
      res,
      { processed: true, duplicate: result.duplicate },
      result.duplicate ? 'Webhook already processed.' : 'Webhook processed.'
    );
  } catch (err) {
    next(err);
  }
});

async function verifyCapturedPayment(
  link: { salesInvoiceId: string; amountPaise: number; razorpayOrderId: string | null },
  paymentId: string
) {
  if (!link.razorpayOrderId) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Payment link has no Razorpay order.');
  }

  const [payment, order] = await Promise.all([
    fetchRazorpayTestPayment(paymentId),
    fetchRazorpayTestOrder(link.razorpayOrderId),
  ]);
  if (
    payment.id !== paymentId ||
    payment.status !== 'captured' ||
    payment.order_id !== link.razorpayOrderId ||
    Number(payment.amount) !== link.amountPaise ||
    payment.currency !== 'INR'
  ) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Razorpay payment is not a matching captured payment.');
  }
  if (
    order.id !== link.razorpayOrderId ||
    Number(order.amount) !== link.amountPaise ||
    order.currency !== 'INR' ||
    order.notes?.salesInvoiceId !== link.salesInvoiceId
  ) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Razorpay order does not match this invoice.');
  }
}

async function recordVerifiedGatewayCapture(
  tx: Prisma.TransactionClient,
  paymentLinkId: string,
  providerPaymentId: string
): Promise<{ duplicate: boolean }> {
  await tx.$queryRaw`SELECT "id" FROM "PaymentLink" WHERE "id" = ${paymentLinkId}::uuid FOR UPDATE`;
  const link = await tx.paymentLink.findUniqueOrThrow({
    where: { id: paymentLinkId },
    select: {
      id: true,
      organizationId: true,
      salesInvoiceId: true,
      amountPaise: true,
      status: true,
      expiresAt: true,
      salesInvoice: {
        select: {
          id: true,
          organizationId: true,
          customerId: true,
          invoiceNumber: true,
          salesOrder: { select: { salesRepUserId: true } },
        },
      },
    },
  });
  await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${link.salesInvoiceId}::uuid FOR UPDATE`;
  const invoice = await tx.salesInvoice.findUniqueOrThrow({
    where: { id: link.salesInvoiceId },
  });

  const existingPayment = await tx.payment.findFirst({
    where: {
      organizationId: link.organizationId,
      direction: PaymentDirection.INBOUND_CUSTOMER,
      paymentMethod: PaymentMethod.RAZORPAY_TEST,
      referenceNumber: providerPaymentId,
    },
    include: { allocations: true },
  });
  if (existingPayment) {
    const matchingAllocation = existingPayment.allocations.some(
      (allocation) =>
        allocation.salesInvoiceId === invoice.id && allocation.allocatedPaise === link.amountPaise
    );
    if (matchingAllocation && link.status === 'PAID') return { duplicate: true };
    throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Razorpay payment is already associated with another transaction.');
  }

  if (link.status === 'PAID') {
    throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Payment link is already paid.');
  }
  if (link.status !== 'ACTIVE') {
    throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Payment link is no longer active.');
  }
  if (link.expiresAt <= new Date()) {
    throw new AppError(410, ERROR_CODES.INVALID_STATE_TRANSITION, 'Payment link has expired.');
  }
  if (invoice.outstandingPaise <= 0 || link.amountPaise > invoice.outstandingPaise) {
    throw new AppError(409, ERROR_CODES.PAYMENT_EXCEEDS_OUTSTANDING, 'Payment exceeds the invoice outstanding balance.');
  }

  const period = await tx.financialPeriod.findFirst({
    where: { organizationId: link.organizationId, status: FinancialPeriodStatus.OPEN },
  });
  if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period.');

  const [clearingAcc, arAcc] = await Promise.all([
    tx.account.findUniqueOrThrow({
      where: { organizationId_code: { organizationId: link.organizationId, code: '1400' } },
    }),
    tx.account.findUniqueOrThrow({
      where: { organizationId_code: { organizationId: link.organizationId, code: '1100' } },
    }),
  ]);

  const now = new Date();
  const payNumber = await nextDocumentNumber(tx, link.organizationId, DOC_PREFIXES.PAYMENT);
  const payment = await tx.payment.create({
    data: {
      organizationId: link.organizationId,
      paymentNumber: payNumber,
      direction: PaymentDirection.INBOUND_CUSTOMER,
      customerId: invoice.customerId,
      paymentDate: now,
      paymentMethod: PaymentMethod.RAZORPAY_TEST,
      accountId: clearingAcc.id,
      amountPaise: link.amountPaise,
      referenceNumber: providerPaymentId,
      status: PaymentStatus.POSTED,
      postedAt: now,
      createdByUserId: link.salesInvoice.salesOrder.salesRepUserId,
      allocations: {
        create: [{ salesInvoiceId: invoice.id, allocatedPaise: link.amountPaise }],
      },
    },
  });

  const newOutstanding = invoice.outstandingPaise - link.amountPaise;
  await tx.salesInvoice.update({
    where: { id: invoice.id },
    data: {
      paidPaise: { increment: link.amountPaise },
      outstandingPaise: newOutstanding,
      status:
        newOutstanding === 0
          ? SalesInvoiceStatus.PAID
          : SalesInvoiceStatus.PARTIALLY_PAID,
    },
  });

  const journalNumber = await nextDocumentNumber(
    tx,
    link.organizationId,
    DOC_PREFIXES.JOURNAL_ENTRY
  );
  await tx.journalEntry.create({
    data: {
      organizationId: link.organizationId,
      journalNumber,
      journalDate: now,
      financialPeriodId: period.id,
      referenceType: 'RAZORPAY_CAPTURE',
      referenceId: payment.id,
      referenceNumber: providerPaymentId,
      sourcePostingKey: `RZP_${providerPaymentId}`,
      description: `Razorpay Test Capture for ${invoice.invoiceNumber}`,
      totalDebitPaise: link.amountPaise,
      totalCreditPaise: link.amountPaise,
      status: JournalStatus.POSTED,
      isSystemGenerated: true,
      createdByUserId: link.salesInvoice.salesOrder.salesRepUserId,
      postedAt: now,
      lines: {
        create: [
          { accountId: clearingAcc.id, debitPaise: link.amountPaise, creditPaise: 0 },
          { accountId: arAcc.id, debitPaise: 0, creditPaise: link.amountPaise },
        ],
      },
    },
  });

  await tx.paymentLink.updateMany({
    where: {
      salesInvoiceId: invoice.id,
      status: 'ACTIVE',
      id: { not: link.id },
    },
    data: { status: 'CANCELLED' },
  });
  await tx.paymentLink.update({
    where: { id: link.id },
    data: { status: 'PAID', paidAt: now },
  });

  return { duplicate: false };
}
