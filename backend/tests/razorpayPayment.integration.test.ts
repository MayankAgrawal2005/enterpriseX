import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { execSync } from 'child_process';
import { randomUUID } from 'crypto';

const providerMocks = vi.hoisted(() => ({
  createOrder: vi.fn(),
  fetchOrder: vi.fn(),
  fetchPayment: vi.fn(),
  verifyPaymentSignature: vi.fn(),
  verifyWebhookSignature: vi.fn(),
  sendEmail: vi.fn(),
  orders: new Map<string, { id: string; amount: number; currency: string; notes: { salesInvoiceId: string } }>(),
  payments: new Map<string, { id: string; order_id: string; amount: number; currency: string; status: string }>(),
  orderSequence: 0,
}));

vi.mock('../src/integrations/razorpay', () => ({
  createRazorpayTestOrder: providerMocks.createOrder,
  fetchRazorpayTestOrder: providerMocks.fetchOrder,
  fetchRazorpayTestPayment: providerMocks.fetchPayment,
  getRazorpayTestKeyId: vi.fn(() => 'rzp_test_public'),
  isRazorpayConfigured: vi.fn(() => true),
  verifyRazorpayPaymentSignature: providerMocks.verifyPaymentSignature,
  verifyRazorpayWebhookSignature: providerMocks.verifyWebhookSignature,
}));

vi.mock('../src/integrations/brevo', () => ({
  sendTransactionalEmail: providerMocks.sendEmail,
}));

import { createApp } from '../src/app';
import { prisma, disconnectPrisma } from '../src/config/prisma';

vi.setConfig({ testTimeout: 30000 });

const testDbUrl = process.env.TEST_DATABASE_URL || '';
let isolatedTestDb = false;
try {
  const parsedUrl = new URL(testDbUrl);
  isolatedTestDb =
    ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname) &&
    parsedUrl.port === '5433' &&
    parsedUrl.pathname.toLowerCase().includes('test');
} catch {
  isolatedTestDb = false;
}

const describeDb = isolatedTestDb ? describe : describe.skip;

describeDb('Razorpay invoice settlement (isolated local test DB)', () => {
  const app = createApp();
  const invoiceIds: string[] = [];
  const salesOrderIds: string[] = [];
  const paymentLinkIds: string[] = [];
  const paymentIds: string[] = [];
  const webhookEventIds: string[] = [];
  let financeCookie: string[] = [];
  let financeUserId = '';
  let organizationId = '';
  let customerId = '';
  let branchId = '';
  let departmentId = '';
  let warehouseId = '';

  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
    process.env.DIRECT_URL = testDbUrl;
    process.env.ENABLE_DEMO_SEED = 'true';
    process.env.DEMO_SEED_PASSWORD = process.env.DEMO_SEED_PASSWORD || '12345678';
    execSync('npx tsx prisma/seed.ts', {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: testDbUrl, DIRECT_URL: testDbUrl },
      stdio: 'inherit',
    });

    const finance = await prisma.user.findFirstOrThrow({
      where: { email: 'finance@enterprisex.com' },
      select: { id: true, organizationId: true },
    });
    financeUserId = finance.id;
    organizationId = finance.organizationId!;
    const [customer, branch, department, warehouse] = await Promise.all([
      prisma.customer.findFirstOrThrow({ where: { organizationId, code: 'CUS-0001' } }),
      prisma.branch.findFirstOrThrow({ where: { organizationId, code: 'BR-001' } }),
      prisma.department.findFirstOrThrow({ where: { organizationId, name: 'Finance' } }),
      prisma.warehouse.findFirstOrThrow({ where: { organizationId, code: 'WH-001' } }),
    ]);
    customerId = customer.id;
    branchId = branch.id;
    departmentId = department.id;
    warehouseId = warehouse.id;

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'finance@enterprisex.com', password: process.env.DEMO_SEED_PASSWORD });
    expect(login.status).toBe(200);
    financeCookie = login.headers['set-cookie'] as unknown as string[];
  }, 60000);

  afterAll(async () => {
    if (paymentIds.length) {
      await prisma.journalEntry.deleteMany({ where: { referenceNumber: { in: paymentIds } } });
      await prisma.payment.deleteMany({ where: { referenceNumber: { in: paymentIds } } });
    }
    if (paymentLinkIds.length) {
      await prisma.emailDeliveryLog.deleteMany({
        where: { organizationId, relatedRecordId: { in: paymentLinkIds } },
      });
      await prisma.paymentLink.deleteMany({ where: { id: { in: paymentLinkIds } } });
    }
    if (webhookEventIds.length) {
      await prisma.paymentProviderEvent.deleteMany({
        where: { providerEventId: { in: webhookEventIds } },
      });
    }
    if (invoiceIds.length) {
      await prisma.salesInvoice.deleteMany({ where: { id: { in: invoiceIds } } });
    }
    if (salesOrderIds.length) {
      await prisma.salesOrder.deleteMany({ where: { id: { in: salesOrderIds } } });
    }
    await disconnectPrisma();
  });

  beforeAll(() => {
    providerMocks.createOrder.mockImplementation(async (params: {
      amountPaise: number;
      notes?: { salesInvoiceId: string };
    }) => {
      const id = `order_test_generated_${++providerMocks.orderSequence}`;
      const order = {
        id,
        amount: params.amountPaise,
        currency: 'INR',
        notes: { salesInvoiceId: params.notes?.salesInvoiceId ?? '' },
      };
      providerMocks.orders.set(id, order);
      return { ...order, isTestMode: true };
    });
    providerMocks.fetchOrder.mockImplementation(async (id: string) => providerMocks.orders.get(id));
    providerMocks.fetchPayment.mockImplementation(async (id: string) => providerMocks.payments.get(id));
    providerMocks.verifyPaymentSignature.mockImplementation(
      ({ signature }: { signature: string }) => signature === 'valid-signature'
    );
    providerMocks.verifyWebhookSignature.mockImplementation(
      (_body: Buffer, signature: string) => signature === 'valid-webhook-signature'
    );
    providerMocks.sendEmail.mockResolvedValue({ status: 'ACCEPTED', messageId: 'message-test' });
  });

  async function createInvoice(amountPaise = 472500) {
    const suffix = cryptoRandomSuffix();
    const now = new Date();
    const salesOrder = await prisma.salesOrder.create({
      data: {
        organizationId,
        orderNumber: `EX086-${suffix}`,
        customerId,
        orderDate: now,
        expectedDeliveryDate: new Date(now.getTime() + 30 * 86400000),
        branchId,
        departmentId,
        warehouseId,
        salesRepUserId: financeUserId,
        billingAddressSnapshot: 'Test billing address',
        shippingAddressSnapshot: 'Test shipping address',
        paymentTerms: 'NET_30',
        subtotalPaise: amountPaise,
        discountPaise: 0,
        taxablePaise: amountPaise,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: amountPaise,
        status: 'DISPATCHED',
      },
    });
    salesOrderIds.push(salesOrder.id);
    const invoice = await prisma.salesInvoice.create({
      data: {
        organizationId,
        invoiceNumber: `EX086-${suffix}`,
        salesOrderId: salesOrder.id,
        customerId,
        invoiceDate: now,
        dueDate: new Date(now.getTime() + 30 * 86400000),
        branchId,
        billingAddressSnapshot: 'Test billing address',
        shippingAddressSnapshot: 'Test shipping address',
        paymentTerms: 'NET_30',
        subtotalPaise: amountPaise,
        discountPaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: amountPaise,
        outstandingPaise: amountPaise,
        status: 'POSTED',
        postedAt: now,
      },
    });
    invoiceIds.push(invoice.id);
    return invoice;
  }

  async function createLink(
    invoiceId: string,
    amountPaise: number,
    options: { expiresAt?: Date; status?: string; orderSuffix?: string } = {}
  ) {
    const orderId = `order_test_${options.orderSuffix ?? cryptoRandomSuffix()}`;
    providerMocks.orders.set(orderId, {
      id: orderId,
      amount: amountPaise,
      currency: 'INR',
      notes: { salesInvoiceId: invoiceId },
    });
    const link = await prisma.paymentLink.create({
      data: {
        organizationId,
        token: `EX086-${cryptoRandomSuffix()}`,
        salesInvoiceId: invoiceId,
        customerEmail: 'customer1@example.com',
        amountPaise,
        razorpayOrderId: orderId,
        status: options.status ?? 'ACTIVE',
        expiresAt: options.expiresAt ?? new Date(Date.now() + 7 * 86400000),
      },
    });
    paymentLinkIds.push(link.id);
    return link;
  }

  function addCapturedPayment(paymentId: string, orderId: string, amountPaise: number) {
    providerMocks.payments.set(paymentId, {
      id: paymentId,
      order_id: orderId,
      amount: amountPaise,
      currency: 'INR',
      status: 'captured',
    });
  }

  it('creates and reuses a single active payment link, then explicitly sends to the configured customer email', async () => {
    const invoice = await createInvoice();
    const reusable = await createLink(invoice.id, 472500);
    const duplicate = await createLink(invoice.id, 472500);

    const response = await request(app)
      .post('/api/v1/finance/payment-links')
      .set('Cookie', financeCookie)
      .send({
        salesInvoiceId: invoice.id,
        amountPaise: 472500,
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
      });
    expect(response.status).toBe(200);
    expect(response.body.data.reused).toBe(true);
    expect([reusable.id, duplicate.id]).toContain(response.body.data.id);
    const activeId = response.body.data.id as string;
    const cancelledId = activeId === reusable.id ? duplicate.id : reusable.id;
    expect(await prisma.paymentLink.findUniqueOrThrow({ where: { id: cancelledId } })).toMatchObject({
      status: 'CANCELLED',
    });

    const emailResponse = await request(app)
      .post(`/api/v1/finance/payment-links/${activeId}/send`)
      .set('Cookie', financeCookie);
    expect(emailResponse.status).toBe(200);
    expect(emailResponse.body.data).toMatchObject({
      recipient: 'customer1@example.com',
      status: 'ACCEPTED',
      action: 'SEND',
    });
    expect(providerMocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ recipient: 'customer1@example.com', eventType: 'PAYMENT_LINK' })
    );
  });

  it('returns all payment links so older invoice links remain available in history', async () => {
    const invoice = await createInvoice();
    const links = await Promise.all(
      Array.from({ length: 6 }, () => createLink(invoice.id, 1000))
    );

    const response = await request(app)
      .get('/api/v1/finance/sales-invoices?pageSize=50')
      .set('Cookie', financeCookie);

    expect(response.status).toBe(200);
    const listedInvoice = response.body.data.items.find(
      (item: { id: string }) => item.id === invoice.id
    );
    expect(listedInvoice.paymentLinks.map((link: { id: string }) => link.id)).toEqual(
      expect.arrayContaining(links.map((link) => link.id))
    );
    expect(listedInvoice.paymentLinks).toHaveLength(6);
  });

  it('rejects invalid signatures and prevents expired or already-settled links from being paid', async () => {
    const expiredInvoice = await createInvoice();
    const expiredLink = await createLink(expiredInvoice.id, 472500, {
      expiresAt: new Date(Date.now() - 1000),
    });
    addCapturedPayment('pay_test_expired', expiredLink.razorpayOrderId!, 472500);

    const expiredPage = await request(app).get(`/api/v1/public/pay/${expiredLink.token}`);
    expect(expiredPage.body.data).toMatchObject({ status: 'EXPIRED', canPay: false });

    const invalidSignature = await request(app)
      .post(`/api/v1/public/pay/${expiredLink.token}/verify`)
      .send({
        razorpay_order_id: expiredLink.razorpayOrderId,
        razorpay_payment_id: 'pay_test_expired',
        razorpay_signature: 'invalid',
      });
    expect(invalidSignature.status).toBe(400);

    const expiredVerification = await request(app)
      .post(`/api/v1/public/pay/${expiredLink.token}/verify`)
      .send({
        razorpay_order_id: expiredLink.razorpayOrderId,
        razorpay_payment_id: 'pay_test_expired',
        razorpay_signature: 'valid-signature',
      });
    expect(expiredVerification.status).toBe(410);
    expect(
      await prisma.payment.count({ where: { referenceNumber: 'pay_test_expired' } })
    ).toBe(0);

    const settledInvoice = await createInvoice();
    await prisma.salesInvoice.update({
      where: { id: settledInvoice.id },
      data: { outstandingPaise: 0, paidPaise: 472500, status: 'PAID' },
    });
    const settledLink = await createLink(settledInvoice.id, 472500);
    addCapturedPayment('pay_test_already_paid', settledLink.razorpayOrderId!, 472500);
    const settledPage = await request(app).get(`/api/v1/public/pay/${settledLink.token}`);
    expect(settledPage.body.data).toMatchObject({ status: 'PAID', canPay: false });
    const paidVerification = await request(app)
      .post(`/api/v1/public/pay/${settledLink.token}/verify`)
      .send({
        razorpay_order_id: settledLink.razorpayOrderId,
        razorpay_payment_id: 'pay_test_already_paid',
        razorpay_signature: 'valid-signature',
      });
    expect(paidVerification.status).toBe(409);
  });

  it('verifies captured payment, settles the invoice once, posts balanced clearing entries and cancels sibling links', async () => {
    const invoice = await createInvoice();
    const link = await createLink(invoice.id, 472500);
    const siblingLink = await createLink(invoice.id, 472500);
    addCapturedPayment('pay_test_settlement', link.razorpayOrderId!, 472500);
    paymentIds.push('pay_test_settlement');

    const invalidWebhook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'invalid')
      .send(JSON.stringify({ event: 'payment.captured' }));
    expect(invalidWebhook.status).toBe(401);

    const verificationBody = {
      razorpay_order_id: link.razorpayOrderId,
      razorpay_payment_id: 'pay_test_settlement',
      razorpay_signature: 'valid-signature',
    };
    const verified = await request(app)
      .post(`/api/v1/public/pay/${link.token}/verify`)
      .send(verificationBody);
    expect(verified.status).toBe(200);
    expect(verified.body.data).toMatchObject({ status: 'PAID', duplicate: false });

    const duplicate = await request(app)
      .post(`/api/v1/public/pay/${link.token}/verify`)
      .send(verificationBody);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.duplicate).toBe(true);

    const settledInvoice = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(settledInvoice).toMatchObject({
      paidPaise: 472500,
      outstandingPaise: 0,
      status: 'PAID',
    });
    const payment = await prisma.payment.findFirstOrThrow({
      where: { referenceNumber: 'pay_test_settlement' },
      include: { allocations: true },
    });
    expect(payment.allocations).toMatchObject([
      { salesInvoiceId: invoice.id, allocatedPaise: 472500 },
    ]);
    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: { sourcePostingKey: 'RZP_pay_test_settlement' },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    expect(journal).toMatchObject({
      totalDebitPaise: 472500,
      totalCreditPaise: 472500,
      status: 'POSTED',
    });
    expect(journal.lines.map((line) => [line.account.code, line.debitPaise, line.creditPaise])).toEqual([
      ['1400', 472500, 0],
      ['1100', 0, 472500],
    ]);
    expect(await prisma.paymentLink.findUniqueOrThrow({ where: { id: siblingLink.id } })).toMatchObject({
      status: 'CANCELLED',
    });
    expect(await prisma.payment.count({ where: { referenceNumber: 'pay_test_settlement' } })).toBe(1);
  });

  it('processes captured-payment webhooks idempotently and validates amount and order association', async () => {
    const invoice = await createInvoice();
    const link = await createLink(invoice.id, 472500);
    const eventId = `evt_${cryptoRandomSuffix()}`;
    const paymentId = `pay_test_webhook_${cryptoRandomSuffix()}`;
    webhookEventIds.push(eventId);
    paymentIds.push(paymentId);
    addCapturedPayment(paymentId, link.razorpayOrderId!, 472500);
    const rawEvent = JSON.stringify({
      id: eventId,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: link.razorpayOrderId,
            amount: 472500,
            currency: 'INR',
          },
        },
      },
    });

    const webhook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'valid-webhook-signature')
      .set('x-razorpay-event-id', eventId)
      .send(rawEvent);
    expect(webhook.status).toBe(200);
    expect(webhook.body.data.processed).toBe(true);
    const duplicate = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'valid-webhook-signature')
      .set('x-razorpay-event-id', eventId)
      .send(rawEvent);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.duplicate).toBe(true);
    expect(await prisma.payment.count({ where: { referenceNumber: paymentId } })).toBe(1);

    const badAmountEvent = {
      id: `evt_${cryptoRandomSuffix()}`,
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_test_wrong_amount',
            order_id: link.razorpayOrderId,
            amount: 1,
            currency: 'INR',
          },
        },
      },
    };
    const wrongAmount = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'valid-webhook-signature')
      .set('x-razorpay-event-id', badAmountEvent.id)
      .send(JSON.stringify(badAmountEvent));
    expect(wrongAmount.status).toBe(400);
    expect(await prisma.payment.count({ where: { referenceNumber: 'pay_test_wrong_amount' } })).toBe(0);

    const associationInvoice = await createInvoice();
    const associationLink = await createLink(associationInvoice.id, 472500);
    const associationPaymentId = `pay_test_assoc_${cryptoRandomSuffix()}`;
    addCapturedPayment(associationPaymentId, associationLink.razorpayOrderId!, 472500);
    paymentIds.push(associationPaymentId);
    const mismatchedOrder = providerMocks.orders.get(associationLink.razorpayOrderId!)!;
    providerMocks.orders.set(associationLink.razorpayOrderId!, {
      ...mismatchedOrder,
      notes: { salesInvoiceId: '00000000-0000-4000-8000-000000000001' },
    });
    const wrongAssociation = await request(app)
      .post(`/api/v1/public/pay/${associationLink.token}/verify`)
      .send({
        razorpay_order_id: associationLink.razorpayOrderId,
        razorpay_payment_id: associationPaymentId,
        razorpay_signature: 'valid-signature',
      });
    expect(wrongAssociation.status).toBe(422);
    expect(await prisma.payment.count({ where: { referenceNumber: associationPaymentId } })).toBe(0);
  });
});

function cryptoRandomSuffix(): string {
  return randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
}
