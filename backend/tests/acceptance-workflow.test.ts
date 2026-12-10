import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PrismaClient, UserRole } from '@prisma/client';
import { createApp } from '../src/app';

const testDbUrl = process.env.TEST_DATABASE_URL || '';
const isIsolatedTestDb =
  testDbUrl.length > 0 &&
  !testDbUrl.includes('supabase.co') &&
  !testDbUrl.includes('pooler.supabase');

const describeDb = isIsolatedTestDb ? describe : describe.skip;

describeDb('Section 39 — Fresh Company Complete Manual Testing Acceptance Workflow (Isolated Test DB)', () => {
  const app = createApp();
  const prisma = new PrismaClient();
  let superAdminCookie: string[] = [];

  async function loginAs(email: string, password = process.env.DEMO_SEED_PASSWORD || '12345678') {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.headers['set-cookie'] as unknown as string[];
  }

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL || '';
    if (!dbUrl.includes('localhost:5433') && !dbUrl.includes('enterprisex_test')) {
      throw new Error('Refusing to run acceptance workflow test against non-test database!');
    }
    superAdminCookie = await loginAs('superadmin@enterprisex.com');
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('executes full Style Shirts fresh-company workflow from registration to balanced financials', async () => {
    const ts = Date.now();
    const adminEmail = `admin.ss.${ts}@example.com`;
    const managerEmail = `mgr.ss.${ts}@example.com`;
    const procEmail = `proc.ss.${ts}@example.com`;
    const whEmail = `wh.ss.${ts}@example.com`;
    const salesEmail = `sales.ss.${ts}@example.com`;
    const finEmail = `fin.ss.${ts}@example.com`;

    const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: 'FREE-DEMO' } });

    // 1. Register & Approve Company
    const regRes = await request(app)
      .post('/api/v1/public/register-company')
      .send({
        companyName: `Style Shirts Accept ${ts}`,
        industry: 'Clothing & Apparel',
        companyEmail: `co.${ts}@example.com`,
        companyPhone: '9876500001',
        addressLine1: '10 MG Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pinCode: '452001',
        country: 'India',
        adminFullName: 'Mayank Agrawal',
        adminEmail,
        adminPhone: '9876500002',
        selectedPlanId: plan.id,
        acceptedTerms: true,
        acceptedPrivacy: true,
      });
    expect(regRes.status).toBe(201);
    const regId = regRes.body.data.id;

    const approveRes = await request(app)
      .post(`/api/v1/platform/registrations/${regId}/approve`)
      .set('Cookie', superAdminCookie)
      .send({ remarks: 'Approved', sendActivationEmail: true });
    expect(approveRes.status).toBe(200);
    const orgId = approveRes.body.data.organization.id;

    // Activate ERP Admin
    const actToken = approveRes.body.data.activationToken;
    expect(actToken).toBeTruthy();
    const actRes = await request(app)
      .post('/api/v1/auth/activate-account')
      .send({ token: actToken, newPassword: 'Password@123' });
    expect(actRes.status).toBe(200);

    const adminCookie = await loginAs(adminEmail, 'Password@123');

    // 2. Create Branch, Warehouse, 5 Departments
    const brRes = await request(app)
      .post('/api/v1/admin/branches')
      .set('Cookie', adminCookie)
      .send({
        code: 'BR-001',
        name: 'Indore Head Office',
        addressLine1: '10 MG Road',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pinCode: '452001',
        phone: '9876543210',
        email: 'indore@example.com',
      });
    expect(brRes.status).toBe(201);
    const branchId = brRes.body.data.id;

    const whRes = await request(app)
      .post('/api/v1/admin/warehouses')
      .set('Cookie', adminCookie)
      .send({
        code: 'WH-001',
        name: 'Clothing Warehouse',
        branchId,
        address: 'Industrial Estate',
        city: 'Indore',
        state: 'Madhya Pradesh',
        pinCode: '452001',
        contactNumber: '9876543210',
      });
    expect(whRes.status).toBe(201);
    const warehouseId = whRes.body.data.id;

    const deptIds: Record<string, string> = {};
    for (const [code, name] of [
      ['ADMIN', 'Administration'],
      ['PROC', 'Procurement'],
      ['WH', 'Warehouse'],
      ['SALES', 'Sales'],
      ['FIN', 'Finance'],
    ]) {
      const dRes = await request(app)
        .post('/api/v1/admin/departments')
        .set('Cookie', adminCookie)
        .send({ code, name, branchId });
      expect(dRes.status).toBe(201);
      deptIds[code] = dRes.body.data.id;
    }

    // 3. Create 5 Staff + Grant Manager Multi-Department Scope + Approval Limit
    async function createAndActivateStaff(
      fullName: string,
      email: string,
      role: UserRole,
      departmentId: string,
      extra: Record<string, unknown> = {}
    ) {
      const sRes = await request(app)
        .post('/api/v1/admin/staff')
        .set('Cookie', adminCookie)
        .send({
          fullName,
          email,
          phone: '9876543210',
          role,
          primaryBranchId: branchId,
          primaryDepartmentId: departmentId,
          branchIds: [branchId],
          ...extra,
        });
      expect(sRes.status).toBe(201);
      const userId = sRes.body.data.id;
      const crypto = await import('crypto');
      const stInv = await prisma.staffInvitation.findFirstOrThrow({ where: { userId } });
      const tok = `tok-${userId}`;
      await prisma.staffInvitation.update({
        where: { id: stInv.id },
        data: { tokenHash: crypto.createHash('sha256').update(tok).digest('hex') },
      });
      const aRes = await request(app)
        .post('/api/v1/auth/activate-account')
        .send({ token: tok, newPassword: 'Password@123' });
      expect(aRes.status).toBe(200);
      return { userId, cookie: await loginAs(email, 'Password@123') };
    }

    const mgr = await createAndActivateStaff('Manoj Sharma', managerEmail, UserRole.DEPARTMENT_MANAGER, deptIds.ADMIN, {
      departmentIds: Object.values(deptIds),
      approvalLimitPaise: 100000000, // ₹10,00,000
    });
    const proc = await createAndActivateStaff('Rahul Verma', procEmail, UserRole.PROCUREMENT_OFFICER, deptIds.PROC);
    const whOp = await createAndActivateStaff('Amit Kumar', whEmail, UserRole.WAREHOUSE_OPERATOR, deptIds.WH, {
      warehouseIds: [warehouseId],
    });
    const salesUser = await createAndActivateStaff('Pooja Sharma', salesEmail, UserRole.SALES_USER, deptIds.SALES);
    const finUser = await createAndActivateStaff('Neha Verma', finEmail, UserRole.FINANCE_OFFICER, deptIds.FIN);

    // 4. Master Data: Category, Variable Product + Variant, Vendor, Customer
    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Cookie', adminCookie)
      .send({ code: 'CAT-001', name: "Men's Clothing" });
    expect(catRes.status).toBe(201);
    const categoryId = catRes.body.data.id;

    const unitsRes = await request(app).get('/api/v1/admin/units').set('Cookie', adminCookie);
    const pcsUnit = unitsRes.body.data.find((u: { symbol: string }) => u.symbol === 'PCS');
    const taxRes = await request(app).get('/api/v1/admin/tax-rates').set('Cookie', adminCookie);
    const gst5 = taxRes.body.data.find((t: { percentage: string | number }) => Number(t.percentage) === 5);
    expect(pcsUnit).toBeTruthy();
    expect(gst5).toBeTruthy();

    const prodRes = await request(app)
      .post('/api/v1/master/products')
      .set('Cookie', adminCookie)
      .send({
        sku: 'SHIRT-BASE',
        name: 'Formal Shirt',
        productType: 'VARIABLE',
        categoryId,
        unitId: pcsUnit.id,
        taxRateId: gst5.id,
        purchasePricePaise: 40000,
        sellingPricePaise: 80000,
        attributes: [
          { name: 'Size', values: ['M'] },
          { name: 'Color', values: ['White'] },
        ],
        variants: [
          {
            sku: 'SHIRT-BASE-M-WHI',
            variantName: 'M / White',
            attributeValues: { Size: 'M', Color: 'White' },
            purchasePricePaise: 40000,
            sellingPricePaise: 80000,
          },
        ],
      });
    expect(prodRes.status).toBe(201);
    const productId = prodRes.body.data.id;
    const variantId = prodRes.body.data.variants[0].id;

    const vndRes = await request(app)
      .post('/api/v1/master/vendors')
      .set('Cookie', adminCookie)
      .send({
        name: 'Fashion Garments Supplier',
        contactPerson: 'Ramesh Kumar',
        email: `vnd.${ts}@example.com`,
        phone: '9876540001',
        addressLine1: 'Surat Textile Market',
        city: 'Surat',
        state: 'Gujarat',
        pinCode: '395002',
        country: 'India',
        paymentTerms: 'NET_30',
      });
    expect(vndRes.status).toBe(201);
    const vendorId = vndRes.body.data.id;

    const custRes = await request(app)
      .post('/api/v1/master/customers')
      .set('Cookie', adminCookie)
      .send({
        name: 'City Fashion Store',
        customerType: 'BUSINESS',
        contactPerson: 'Suresh Jain',
        email: `cust.${ts}@example.com`,
        phone: '9876540002',
        billingAddress1: 'Rajwada, Indore',
        billingCity: 'Indore',
        billingState: 'Madhya Pradesh',
        billingPinCode: '452001',
        sameAsBilling: true,
        paymentTerms: 'NET_15',
      });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.data.id;

    // 5. Verify Inactive Approval Rule Blocks Submission (never silently auto-approves)
    const blockedPr = await request(app)
      .post('/api/v1/procurement/purchase-requisitions')
      .set('Cookie', proc.cookie)
      .send({
        branchId,
        departmentId: deptIds.PROC,
        requiredByDate: new Date(Date.now() + 7 * 86400000).toISOString(),
        purpose: 'Should be blocked until rule active',
        priority: 'NORMAL',
        submitForApproval: true,
        lines: [{ productId, variantId, quantity: 100, estimatedUnitPricePaise: 40000 }],
      });
    expect(blockedPr.status).toBe(422);
    expect(blockedPr.body.error.message).toContain('No active approval rule is configured');

    // Configure & Activate Approval Rules
    const rulesRes = await request(app).get('/api/v1/admin/approval-rules').set('Cookie', adminCookie);
    for (const rule of rulesRes.body.data) {
      await request(app)
        .patch(`/api/v1/admin/approval-rules/${rule.id}`)
        .set('Cookie', adminCookie)
        .send({
          approverRole: UserRole.DEPARTMENT_MANAGER,
          specificUserId: mgr.userId,
          maxAmountPaise: null,
          isActive: true,
        });
    }

    // 6. Control Account Rejection + Opening Capital Manual Journal (₹2,00,000)
    const accountsRes = await request(app).get('/api/v1/finance/accounts').set('Cookie', finUser.cookie);
    const bankAcc = accountsRes.body.data.find((a: { code: string }) => a.code === '1010');
    const equityAcc = accountsRes.body.data.find((a: { code: string }) => a.code === '3000');
    const arAcc = accountsRes.body.data.find((a: { code: string }) => a.code === '1100');

    const badJournal = await request(app)
      .post('/api/v1/finance/journals')
      .set('Cookie', finUser.cookie)
      .send({
        journalDate: new Date().toISOString(),
        branchId,
        description: 'Invalid control account posting',
        lines: [
          { accountId: bankAcc.id, debitPaise: 10000, creditPaise: 0 },
          { accountId: arAcc.id, debitPaise: 0, creditPaise: 10000 },
        ],
      });
    expect(badJournal.status).toBe(403);

    const capJRes = await request(app)
      .post('/api/v1/finance/journals')
      .set('Cookie', finUser.cookie)
      .send({
        journalDate: new Date().toISOString(),
        branchId,
        referenceNumber: 'SS-CAPITAL-001',
        description: 'Initial capital investment in Style Shirts',
        submitForApproval: true,
        lines: [
          { accountId: bankAcc.id, debitPaise: 20000000, creditPaise: 0 },
          { accountId: equityAcc.id, debitPaise: 0, creditPaise: 20000000 },
        ],
      });
    expect(capJRes.status).toBe(201);
    const capJId = capJRes.body.data.id;

    const capApproval = await prisma.approvalRequest.findFirstOrThrow({ where: { entityId: capJId } });
    const appCapRes = await request(app)
      .post(`/api/v1/approvals/${capApproval.id}/approve`)
      .set('Cookie', mgr.cookie)
      .send({});
    expect(appCapRes.status).toBe(200);

    const postCapRes = await request(app)
      .post(`/api/v1/finance/journals/${capJId}/post`)
      .set('Cookie', finUser.cookie);
    expect(postCapRes.status).toBe(200);

    // 7. Budget ₹1,00,000
    const periodsRes = await request(app).get('/api/v1/finance/periods').set('Cookie', finUser.cookie);
    const openPeriod = periodsRes.body.data[0];

    const budRes = await request(app)
      .post('/api/v1/finance/budgets')
      .set('Cookie', mgr.cookie)
      .send({
        name: 'Annual Clothing Procurement Budget',
        fiscalYear: openPeriod.fiscalYear,
        branchId,
        departmentId: deptIds.PROC,
        category: 'PROCUREMENT',
        allocatedPaise: 10000000, // ₹1,00,000
        startDate: openPeriod.startDate,
        endDate: openPeriod.endDate,
      });
    expect(budRes.status).toBe(201);

    // 8. Purchase-to-Pay: PR -> PO (100 PCS @ ₹400 + 5% GST = ₹42,000) -> GRN
    const prRes = await request(app)
      .post('/api/v1/procurement/purchase-requisitions')
      .set('Cookie', proc.cookie)
      .send({
        branchId,
        departmentId: deptIds.PROC,
        requiredByDate: new Date(Date.now() + 7 * 86400000).toISOString(),
        purpose: 'Stock Formal Shirt M/White',
        priority: 'NORMAL',
        submitForApproval: true,
        lines: [{ productId, variantId, quantity: 100, estimatedUnitPricePaise: 40000 }],
      });
    expect(prRes.status).toBe(201);
    const prId = prRes.body.data.id;
    const prApp = await prisma.approvalRequest.findFirstOrThrow({ where: { entityId: prId } });
    await request(app).post(`/api/v1/approvals/${prApp.id}/approve`).set('Cookie', mgr.cookie).send({});

    const poRes = await request(app)
      .post('/api/v1/procurement/purchase-orders')
      .set('Cookie', proc.cookie)
      .send({
        vendorId,
        requisitionId: prId,
        warehouseId,
        branchId,
        departmentId: deptIds.PROC,
        expectedDeliveryDate: new Date(Date.now() + 7 * 86400000).toISOString(),
        submitForApproval: true,
        lines: [{ productId, variantId, orderedQuantity: 100, unitPricePaise: 40000 }],
      });
    expect(poRes.status).toBe(201);
    expect(poRes.body.data.grandTotalPaise).toBe(4200000); // ₹42,000
    const poId = poRes.body.data.id;
    const poLineId = poRes.body.data.lines[0].id;

    const poApp = await prisma.approvalRequest.findFirstOrThrow({ where: { entityId: poId } });
    await request(app).post(`/api/v1/approvals/${poApp.id}/approve`).set('Cookie', mgr.cookie).send({});
    await request(app).post(`/api/v1/procurement/purchase-orders/${poId}/issue`).set('Cookie', proc.cookie);

    // Fractional UOM rejection for PCS
    const fracGrn = await request(app)
      .post('/api/v1/inventory/goods-receipts')
      .set('Cookie', whOp.cookie)
      .send({
        purchaseOrderId: poId,
        deliveryNoteNumber: 'DN-FRAC-001',
        postImmediately: true,
        lines: [{ purchaseOrderLineId: poLineId, receivedQuantity: 1.5, acceptedQuantity: 1.5, rejectedQuantity: 0 }],
      });
    expect(fracGrn.status).toBe(422);

    // Valid GRN for 100 PCS
    const grnRes = await request(app)
      .post('/api/v1/inventory/goods-receipts')
      .set('Cookie', whOp.cookie)
      .send({
        purchaseOrderId: poId,
        deliveryNoteNumber: 'DN-SS-001',
        postImmediately: true,
        lines: [{ purchaseOrderLineId: poLineId, receivedQuantity: 100, acceptedQuantity: 100, rejectedQuantity: 0 }],
      });
    expect(grnRes.status).toBe(201);
    const grnLineId = grnRes.body.data.lines[0].id;

    // 9. Vendor Invoice Mismatch vs Exact 3-Way Match + Overpayment Rejection + Payment
    const badVinRes = await request(app)
      .post('/api/v1/finance/vendor-invoices')
      .set('Cookie', finUser.cookie)
      .send({
        vendorId,
        vendorInvoiceNumber: 'FGS-BAD-001',
        purchaseOrderId: poId,
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
        lines: [{ productId, variantId, goodsReceiptLineId: grnLineId, quantity: 100, unitPricePaise: 45000, taxRatePercent: 5 }],
      });
    expect(badVinRes.status).toBe(201);
    const badMatchRes = await request(app)
      .post(`/api/v1/finance/vendor-invoices/${badVinRes.body.data.id}/match`)
      .set('Cookie', finUser.cookie);
    expect(badMatchRes.body.data.matchingStatus).toBe('PRICE_MISMATCH');

    const vinRes = await request(app)
      .post('/api/v1/finance/vendor-invoices')
      .set('Cookie', finUser.cookie)
      .send({
        vendorId,
        vendorInvoiceNumber: 'FGS-INV-001',
        purchaseOrderId: poId,
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
        lines: [{ productId, variantId, goodsReceiptLineId: grnLineId, quantity: 100, unitPricePaise: 40000, taxRatePercent: 5 }],
      });
    expect(vinRes.status).toBe(201);
    const vinId = vinRes.body.data.id;

    const matchRes = await request(app)
      .post(`/api/v1/finance/vendor-invoices/${vinId}/match`)
      .set('Cookie', finUser.cookie);
    expect(matchRes.body.data.matchingStatus).toBe('MATCHED');

    const postVin = await request(app)
      .post(`/api/v1/finance/vendor-invoices/${vinId}/post`)
      .set('Cookie', finUser.cookie);
    expect(postVin.status).toBe(200);

    // Overpayment rejected
    const overPay = await request(app)
      .post('/api/v1/finance/payments/vendor')
      .set('Cookie', finUser.cookie)
      .send({
        vendorId,
        accountId: bankAcc.id,
        amountPaise: 5000000,
        referenceNumber: 'OVERPAY-001',
        submitForApproval: true,
        allocations: [{ vendorInvoiceId: vinId, allocatedPaise: 5000000 }],
      });
    expect(overPay.status).toBe(422);

    const vPay = await request(app)
      .post('/api/v1/finance/payments/vendor')
      .set('Cookie', finUser.cookie)
      .send({
        vendorId,
        accountId: bankAcc.id,
        amountPaise: 4200000,
        referenceNumber: 'FGS-PAY-001',
        submitForApproval: true,
        allocations: [{ vendorInvoiceId: vinId, allocatedPaise: 4200000 }],
      });
    expect(vPay.status).toBe(201);
    const vPayApp = await prisma.approvalRequest.findFirstOrThrow({ where: { entityId: vPay.body.data.id } });
    await request(app).post(`/api/v1/approvals/${vPayApp.id}/approve`).set('Cookie', mgr.cookie).send({});
    const postVPay = await request(app)
      .post(`/api/v1/finance/payments/${vPay.body.data.id}/post`)
      .set('Cookie', finUser.cookie);
    expect(postVPay.status).toBe(200);

    // 10. Order-to-Cash: SO 30 PCS @ ₹800 + 5% GST = ₹25,200 -> Fulfill -> Dispatch -> Invoice -> Payment
    const soRes = await request(app)
      .post('/api/v1/sales/orders')
      .set('Cookie', salesUser.cookie)
      .send({
        customerId,
        branchId,
        departmentId: deptIds.SALES,
        warehouseId,
        expectedDeliveryDate: new Date(Date.now() + 5 * 86400000).toISOString(),
        submitForApproval: true,
        lines: [{ productId, variantId, orderedQuantity: 30, unitPricePaise: 80000 }],
      });
    expect(soRes.status).toBe(201);
    expect(soRes.body.data.grandTotalPaise).toBe(2520000); // ₹25,200
    const soId = soRes.body.data.id;
    const soLineId = soRes.body.data.lines[0].id;

    const soApp = await prisma.approvalRequest.findFirstOrThrow({ where: { entityId: soId } });
    await request(app).post(`/api/v1/approvals/${soApp.id}/approve`).set('Cookie', mgr.cookie).send({});
    await request(app).post(`/api/v1/sales/orders/${soId}/confirm`).set('Cookie', salesUser.cookie);

    const ful = await prisma.fulfillment.findFirstOrThrow({ where: { salesOrderId: soId }, include: { lines: true } });
    await request(app)
      .post(`/api/v1/sales/fulfillments/${ful.id}/pick`)
      .set('Cookie', whOp.cookie)
      .send({ lines: [{ lineId: ful.lines[0].id, pickedQuantity: 30 }] });
    await request(app)
      .post(`/api/v1/sales/fulfillments/${ful.id}/pack`)
      .set('Cookie', whOp.cookie)
      .send({ numberOfPackages: 3, lines: [{ lineId: ful.lines[0].id, packedQuantity: 30 }] });

    const shpRes = await request(app)
      .post('/api/v1/sales/shipments')
      .set('Cookie', whOp.cookie)
      .send({
        salesOrderId: soId,
        fulfillmentId: ful.id,
        carrierName: 'Express Logistics',
        trackingNumber: `TRK-${ts}`,
        numberOfPackages: 3,
        lines: [{ salesOrderLineId: soLineId, dispatchQuantity: 30 }],
      });
    expect(shpRes.status).toBe(201);
    const shpId = shpRes.body.data.id;

    const dispRes = await request(app)
      .post(`/api/v1/sales/shipments/${shpId}/dispatch`)
      .set('Cookie', whOp.cookie);
    expect(dispRes.status).toBe(200);
    expect(dispRes.body.data.totalCogsPaise).toBe(1200000); // ₹12,000

    await request(app).post(`/api/v1/sales/shipments/${shpId}/deliver`).set('Cookie', whOp.cookie);

    const sinRes = await request(app)
      .post('/api/v1/finance/sales-invoices')
      .set('Cookie', finUser.cookie)
      .send({ salesOrderId: soId, shipmentId: shpId, postImmediately: true });
    expect(sinRes.status).toBe(201);
    expect(sinRes.body.data.grandTotalPaise).toBe(2520000);

    const cPayRes = await request(app)
      .post('/api/v1/finance/payments/customer')
      .set('Cookie', finUser.cookie)
      .send({
        customerId,
        accountId: bankAcc.id,
        amountPaise: 2520000,
        referenceNumber: 'CFS-PAY-001',
        allocations: [{ salesInvoiceId: sinRes.body.data.id, allocatedPaise: 2520000 }],
      });
    expect(cPayRes.status).toBe(201);

    // 11. Verify Exact Final Financials & Stock
    const invBal = await prisma.inventoryBalance.findFirstOrThrow({
      where: { organizationId: orgId, productId, variantId, warehouseId },
    });
    expect(Number(invBal.onHandQuantity)).toBe(70);
    expect(Number(invBal.reservedQuantity)).toBe(0);
    expect(invBal.carryingValuePaise).toBe(2800000); // ₹28,000

    const dashRes = await request(app).get('/api/v1/reports/dashboard').set('Cookie', finUser.cookie);
    expect(dashRes.body.data.kpis.cashAndBankPaise).toBe(18320000); // ₹1,83,200
    expect(dashRes.body.data.kpis.totalInventoryValuePaise).toBe(2800000); // ₹28,000

    const pnlRes = await request(app).get('/api/v1/reports/profit-and-loss').set('Cookie', finUser.cookie);
    expect(pnlRes.body.data.salesRevenuePaise).toBe(2400000); // ₹24,000
    expect(pnlRes.body.data.cogsPaise).toBe(1200000); // ₹12,000
    expect(pnlRes.body.data.grossProfitPaise).toBe(1200000); // ₹12,000

    const tbRes = await request(app).get('/api/v1/reports/trial-balance').set('Cookie', finUser.cookie);
    expect(tbRes.body.data.totals.isBalanced).toBe(true);

    const bsRes = await request(app).get('/api/v1/reports/balance-sheet').set('Cookie', finUser.cookie);
    expect(bsRes.body.data.isBalanced).toBe(true);

    // 12. Closed Financial Period Rejection
    const closeRes = await request(app)
      .post(`/api/v1/finance/periods/${openPeriod.id}/close`)
      .set('Cookie', finUser.cookie);
    expect(closeRes.status).toBe(200);

    const closedJRes = await request(app)
      .post('/api/v1/finance/journals')
      .set('Cookie', finUser.cookie)
      .send({
        journalDate: new Date().toISOString(),
        branchId,
        description: 'Should fail in closed period',
        lines: [
          { accountId: bankAcc.id, debitPaise: 10000, creditPaise: 0 },
          { accountId: equityAcc.id, debitPaise: 0, creditPaise: 10000 },
        ],
      });
    expect(closedJRes.status).toBe(400);
  }, 30000);
});
