import { Router } from 'express';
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
            grandTotalPaise: true,
            outstandingPaise: true,
            organization: { select: { name: true } },
            customer: { select: { name: true } },
          },
        },
      },
    });
    if (!link) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment link not found.');
    return sendSuccess(res, {
      organizationName: link.salesInvoice.organization.name,
      customerName: link.salesInvoice.customer.name,
      invoiceNumber: link.salesInvoice.invoiceNumber,
      payableAmountPaise: link.amountPaise,
      razorpayOrderId: link.razorpayOrderId,
      status: link.expiresAt < new Date() && link.status === 'ACTIVE' ? 'EXPIRED' : link.status,
      expiresAt: link.expiresAt,
      testMode: true,
    });
  } catch (err) {
    next(err);
  }
});

publicPaymentRouter.post('/public/pay/:token/verify', async (req, res, next) => {
  try {
    const schema = z.object({
      razorpay_order_id: z.string(),
      razorpay_payment_id: z.string(),
      razorpay_signature: z.string(),
    });
    const body = schema.parse(req.body);

    const link = await prisma.paymentLink.findUnique({
      where: { token: String(req.params.token) },
      include: { salesInvoice: true },
    });
    if (!link) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment link not found.');
    if (link.status === 'PAID') {
      return sendSuccess(res, { status: 'PAID' }, 'Payment already recorded.');
    }
    if (link.razorpayOrderId !== body.razorpay_order_id) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Order ID mismatch.');
    }

    const valid = verifyRazorpayPaymentSignature({
      orderId: body.razorpay_order_id,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
    });
    if (!valid) {
      throw new AppError(400, ERROR_CODES.UNAUTHORIZED, 'Invalid Razorpay payment signature.');
    }

    await recordVerifiedGatewayCapture(link.id, body.razorpay_payment_id);
    return sendSuccess(res, { status: 'PAID' }, 'Payment verified and recorded.');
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

    const event = JSON.parse(rawBody.toString('utf8')) as {
      id?: string;
      event?: string;
      payload?: { payment?: { entity?: { id: string; order_id: string; amount: number; currency: string } } };
    };
    const eventId = event.id || String(req.headers['x-razorpay-event-id'] || '');
    if (!eventId) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Missing webhook event ID.');
    }

    // Deduplicate provider event
    const existing = await prisma.paymentProviderEvent.findUnique({
      where: { providerEventId: eventId },
    });
    if (existing) {
      return sendSuccess(res, { duplicate: true }, 'Webhook already processed.');
    }

    await prisma.paymentProviderEvent.create({
      data: {
        provider: 'razorpay',
        providerEventId: eventId,
        eventType: event.event || 'unknown',
        payloadJson: event as object,
      },
    });

    if (event.event === 'payment.captured' && event.payload?.payment?.entity) {
      const entity = event.payload.payment.entity;
      const link = await prisma.paymentLink.findUnique({
        where: { razorpayOrderId: entity.order_id },
      });
      if (link && link.status !== 'PAID') {
        if (entity.amount !== link.amountPaise || entity.currency !== 'INR') {
          throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Payment amount or currency mismatch.');
        }
        await recordVerifiedGatewayCapture(link.id, entity.id);
      }
    }

    return sendSuccess(res, { processed: true }, 'Webhook processed.');
  } catch (err) {
    next(err);
  }
});

async function recordVerifiedGatewayCapture(paymentLinkId: string, providerPaymentId: string) {
  await prisma.$transaction(async (tx) => {
    const link = await tx.paymentLink.findUniqueOrThrow({
      where: { id: paymentLinkId },
      include: { salesInvoice: true },
    });
    if (link.status === 'PAID') return;

    const inv = link.salesInvoice;
    const period = await tx.financialPeriod.findFirst({
      where: { organizationId: link.organizationId, status: FinancialPeriodStatus.OPEN },
    });
    if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period.');

    const [clearingAcc, arAcc] = await Promise.all([
      tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: link.organizationId, code: '1400' } } }),
      tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: link.organizationId, code: '1100' } } }),
    ]);

    const payNumber = await nextDocumentNumber(tx, link.organizationId, DOC_PREFIXES.PAYMENT);
    const payment = await tx.payment.create({
      data: {
        organizationId: link.organizationId,
        paymentNumber: payNumber,
        direction: PaymentDirection.INBOUND_CUSTOMER,
        customerId: inv.customerId,
        paymentDate: new Date(),
        paymentMethod: PaymentMethod.RAZORPAY_TEST,
        accountId: clearingAcc.id,
        amountPaise: link.amountPaise,
        referenceNumber: providerPaymentId,
        status: PaymentStatus.POSTED,
        postedAt: new Date(),
        createdByUserId: inv.customerId,
        allocations: { create: [{ salesInvoiceId: inv.id, allocatedPaise: link.amountPaise }] },
      },
    });

    const newPaid = inv.paidPaise + link.amountPaise;
    const newOut = Math.max(0, inv.outstandingPaise - link.amountPaise);
    await tx.salesInvoice.update({
      where: { id: inv.id },
      data: {
        paidPaise: newPaid,
        outstandingPaise: newOut,
        status: newOut === 0 ? SalesInvoiceStatus.PAID : SalesInvoiceStatus.PARTIALLY_PAID,
      },
    });

    const jNum = await nextDocumentNumber(tx, link.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
    await tx.journalEntry.create({
      data: {
        organizationId: link.organizationId,
        journalNumber: jNum,
        journalDate: new Date(),
        financialPeriodId: period.id,
        referenceType: 'RAZORPAY_CAPTURE',
        referenceId: payment.id,
        referenceNumber: providerPaymentId,
        sourcePostingKey: `RZP_${providerPaymentId}`,
        description: `Razorpay Test Capture for ${inv.invoiceNumber}`,
        totalDebitPaise: link.amountPaise,
        totalCreditPaise: link.amountPaise,
        status: JournalStatus.POSTED,
        isSystemGenerated: true,
        createdByUserId: inv.customerId,
        postedAt: new Date(),
        lines: {
          create: [
            { accountId: clearingAcc.id, debitPaise: link.amountPaise, creditPaise: 0 },
            { accountId: arAcc.id, debitPaise: 0, creditPaise: link.amountPaise },
          ],
        },
      },
    });

    await tx.paymentLink.update({
      where: { id: link.id },
      data: { status: 'PAID', paidAt: new Date() },
    });
  });
}
