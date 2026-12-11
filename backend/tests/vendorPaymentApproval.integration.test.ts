import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { createApp } from '../src/app';
import { prisma, disconnectPrisma } from '../src/config/prisma';

const testDbUrl = process.env.TEST_DATABASE_URL || '';
const isIsolatedTestDb =
  testDbUrl.length > 0 &&
  !testDbUrl.includes('supabase.co') &&
  !testDbUrl.includes('pooler.supabase');

const describeDb = isIsolatedTestDb ? describe : describe.skip;

describeDb('Vendor payment approval rule matching (isolated test DB)', () => {
  const app = createApp();
  let financeCookie: string[] = [];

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

    const financeLogin = await request(app).post('/api/v1/auth/login')
      .send({ email: 'finance@enterprisex.com', password: process.env.DEMO_SEED_PASSWORD });
    expect(financeLogin.status).toBe(200);
    financeCookie = financeLogin.headers['set-cookie'] as unknown as string[];
  }, 60000);

  afterAll(async () => {
    await disconnectPrisma();
  });

  it('matches branch and Finance rules, matches All Departments rules, and rolls back failed submissions', async () => {
    const suffix = crypto.randomUUID();
    const [finance, manager, branch, department, vendor, account, warehouse] = await Promise.all([
      prisma.user.findFirstOrThrow({
        where: { email: 'finance@enterprisex.com' },
        select: { id: true, organizationId: true, primaryDepartmentId: true },
      }),
      prisma.user.findFirstOrThrow({
        where: { email: 'manager@enterprisex.com' },
        select: { id: true },
      }),
      prisma.branch.findFirstOrThrow({ where: { code: 'BR-001' } }),
      prisma.department.findFirstOrThrow({ where: { name: 'Finance' } }),
      prisma.vendor.findFirstOrThrow({ where: { code: 'VND-0001' } }),
      prisma.account.findFirstOrThrow({ where: { code: '1010' } }),
      prisma.warehouse.findFirstOrThrow({ where: { code: 'WH-001' } }),
    ]);
    expect(finance.organizationId).toBeTruthy();
    expect(finance.primaryDepartmentId).toBe(department.id);

    const originalRules = await prisma.approvalRule.findMany({
      where: { organizationId: finance.organizationId!, transactionType: 'VENDOR_PAYMENT' },
      select: { id: true, isActive: true },
    });
    const createdRuleIds: string[] = [];
    const createdPaymentIds: string[] = [];
    const createdInvoiceIds: string[] = [];
    let purchaseOrderId: string | undefined;

    try {
      const purchaseOrder = await prisma.purchaseOrder.create({
        data: {
          organizationId: finance.organizationId!,
          poNumber: `EX075-${suffix}`,
          vendorId: vendor.id,
          orderDate: new Date(),
          expectedDeliveryDate: new Date(Date.now() + 30 * 86400000),
          branchId: branch.id,
          departmentId: department.id,
          warehouseId: warehouse.id,
          vendorBillingAddress: 'Test address',
          deliveryAddressSnapshot: 'Test delivery address',
          paymentTerms: 'NET_30',
          subtotalPaise: 2360000,
          discountPaise: 0,
          taxablePaise: 2360000,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalTaxPaise: 0,
          grandTotalPaise: 2360000,
          status: 'ISSUED',
          createdByUserId: finance.id,
          issuedAt: new Date(),
        },
      });
      purchaseOrderId = purchaseOrder.id;

      const invoiceAmounts = [2100000, 260000];
      const invoices: Array<{ id: string }> = [];
      for (const [index, amountPaise] of invoiceAmounts.entries()) {
        const invoice = await prisma.vendorInvoice.create({
          data: {
            organizationId: finance.organizationId!,
            invoiceNumber: `EX075-${suffix}-${index + 1}`,
            vendorInvoiceNumber: `EX075-${suffix}-${index + 1}`,
            vendorId: vendor.id,
            purchaseOrderId: purchaseOrder.id,
            invoiceDate: new Date(),
            dueDate: new Date(Date.now() + 30 * 86400000),
            branchId: branch.id,
            billingAddress: 'Test address',
            paymentTerms: 'NET_30',
            subtotalPaise: amountPaise,
            discountPaise: 0,
            cgstPaise: 0,
            sgstPaise: 0,
            igstPaise: 0,
            totalTaxPaise: 0,
            grandTotalPaise: amountPaise,
            outstandingPaise: amountPaise,
            matchingStatus: 'MATCHED',
            status: 'POSTED',
            postedAt: new Date(),
          },
        });
        invoices.push(invoice);
        createdInvoiceIds.push(invoice.id);
      }

      await prisma.approvalRule.updateMany({
        where: { organizationId: finance.organizationId!, transactionType: 'VENDOR_PAYMENT' },
        data: { isActive: false },
      });
      const failedReference = `EX075-FAILED-${suffix}`;
      const failedSubmission = await request(app)
        .post('/api/v1/finance/payments/vendor')
        .set('Cookie', financeCookie)
        .send({
          vendorId: vendor.id,
          accountId: account.id,
          amountPaise: invoiceAmounts[0],
          referenceNumber: failedReference,
          submitForApproval: true,
          allocations: [{ vendorInvoiceId: invoices[0].id, allocatedPaise: invoiceAmounts[0] }],
        });
      expect(failedSubmission.status).toBe(422);
      expect(failedSubmission.body.error.message).toContain('No active approval rule is configured');
      expect(await prisma.payment.count({
        where: { organizationId: finance.organizationId!, referenceNumber: failedReference },
      })).toBe(0);

      const financeRule = await prisma.approvalRule.create({
        data: {
          organizationId: finance.organizationId!,
          name: `EX075 Branch Finance Rule ${suffix}`,
          transactionType: 'VENDOR_PAYMENT',
          branchId: branch.id,
          departmentId: department.id,
          minAmountPaise: 0,
          maxAmountPaise: 50000000,
          isActive: true,
          steps: {
            create: [{
              sequence: 1,
              approverRole: 'DEPARTMENT_MANAGER',
              specificUserId: manager.id,
              requiredApprovals: 1,
            }],
          },
        },
      });
      createdRuleIds.push(financeRule.id);

      const financeReference = `EX075-FINANCE-${suffix}`;
      const financeSubmission = await request(app)
        .post('/api/v1/finance/payments/vendor')
        .set('Cookie', financeCookie)
        .send({
          vendorId: vendor.id,
          accountId: account.id,
          amountPaise: invoiceAmounts[0],
          referenceNumber: financeReference,
          submitForApproval: true,
          allocations: [{ vendorInvoiceId: invoices[0].id, allocatedPaise: invoiceAmounts[0] }],
        });
      expect(financeSubmission.status).toBe(201);
      createdPaymentIds.push(financeSubmission.body.data.id);
      expect(await prisma.payment.count({
        where: { organizationId: finance.organizationId!, referenceNumber: financeReference },
      })).toBe(1);
      const financeApproval = await prisma.approvalRequest.findFirstOrThrow({
        where: { entityId: financeSubmission.body.data.id },
      });
      expect(financeApproval.transactionType).toBe('VENDOR_PAYMENT');
      expect(financeApproval.organizationId).toBe(finance.organizationId);
      expect(financeApproval.branchId).toBe(branch.id);
      expect(financeApproval.departmentId).toBe(department.id);
      const financeStep = await prisma.approvalStep.findFirstOrThrow({
        where: { approvalRequestId: financeApproval.id, sequence: 1 },
      });
      expect(financeStep.specificUserId).toBe(manager.id);
      expect(financeStep.approverRole).toBe('DEPARTMENT_MANAGER');

      await prisma.approvalRule.updateMany({
        where: { organizationId: finance.organizationId!, transactionType: 'VENDOR_PAYMENT' },
        data: { isActive: false },
      });
      const allDepartmentsRule = await prisma.approvalRule.create({
        data: {
          organizationId: finance.organizationId!,
          name: `EX075 Branch All Departments Rule ${suffix}`,
          transactionType: 'VENDOR_PAYMENT',
          branchId: branch.id,
          departmentId: null,
          minAmountPaise: 0,
          maxAmountPaise: 50000000,
          isActive: true,
          steps: {
            create: [{
              sequence: 1,
              approverRole: 'DEPARTMENT_MANAGER',
              specificUserId: manager.id,
              requiredApprovals: 1,
            }],
          },
        },
      });
      createdRuleIds.push(allDepartmentsRule.id);

      const allDepartmentsReference = `EX075-ALL-DEPTS-${suffix}`;
      const allDepartmentsSubmission = await request(app)
        .post('/api/v1/finance/payments/vendor')
        .set('Cookie', financeCookie)
        .send({
          vendorId: vendor.id,
          accountId: account.id,
          amountPaise: invoiceAmounts[1],
          referenceNumber: allDepartmentsReference,
          submitForApproval: true,
          allocations: [{ vendorInvoiceId: invoices[1].id, allocatedPaise: invoiceAmounts[1] }],
        });
      expect(allDepartmentsSubmission.status).toBe(201);
      createdPaymentIds.push(allDepartmentsSubmission.body.data.id);
      const allDepartmentsApproval = await prisma.approvalRequest.findFirstOrThrow({
        where: { entityId: allDepartmentsSubmission.body.data.id },
      });
      expect(allDepartmentsApproval.branchId).toBe(branch.id);
      expect(allDepartmentsApproval.departmentId).toBe(department.id);
      expect((allDepartmentsApproval.ruleSnapshotJson as { departmentId?: string | null }).departmentId).toBeNull();
    } finally {
      if (createdPaymentIds.length > 0) {
        await prisma.approvalRequest.deleteMany({ where: { entityId: { in: createdPaymentIds } } });
        await prisma.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
      }
      if (createdInvoiceIds.length > 0) {
        await prisma.vendorInvoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
      }
      if (purchaseOrderId) {
        await prisma.purchaseOrder.delete({ where: { id: purchaseOrderId } });
      }
      if (createdRuleIds.length > 0) {
        await prisma.approvalRule.deleteMany({ where: { id: { in: createdRuleIds } } });
      }
      for (const rule of originalRules) {
        await prisma.approvalRule.update({
          where: { id: rule.id },
          data: { isActive: rule.isActive },
        });
      }
    }
  }, 60000);
});
