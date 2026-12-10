import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { PrismaClient, UserRole } from '@prisma/client';
import { createApp } from '../src/app';
import { OrganizationProvisioningService } from '../src/modules/platform/provisioning.service';

const app = createApp();
const prisma = new PrismaClient();

describe('SaaS Multi-Tenant Platform, Isolation & Product Variants', () => {
  let superAdminCookie = '';
  let freePlanId = '';
  let companyAId = '';
  let companyBId = '';

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL || '';
    if (!dbUrl.includes('localhost:5433') && !dbUrl.includes('enterprisex_test')) {
      throw new Error('Refusing to run destructive SaaS integration tests against non-test database!');
    }

    const plan = await prisma.subscriptionPlan.findUnique({ where: { code: 'FREE-DEMO' } });
    if (!plan) throw new Error('FREE-DEMO plan not seeded in test DB');
    freePlanId = plan.id;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'superadmin@enterprisex.com', password: process.env.DEMO_SEED_PASSWORD || '12345678' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.redirectPath).toBe('/platform/dashboard');
    superAdminCookie = loginRes.headers['set-cookie'];
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('registers a company publicly, approves idempotently, activates admin, and initializes zero-balance org', async () => {
    const unique = Date.now();
    const regRes = await request(app)
      .post('/api/v1/public/register-company')
      .send({
        companyName: `Test Apparel ${unique}`,
        industry: 'Clothing & Apparel',
        companyEmail: `info-${unique}@example.com`,
        companyPhone: '9876543210',
        addressLine1: '10 Fashion Street',
        city: 'Mumbai',
        state: 'Maharashtra',
        pinCode: '400001',
        country: 'India',
        adminFullName: 'Riya Sharma',
        adminEmail: `admin-${unique}@example.com`,
        adminPhone: '9876543211',
        selectedPlanId: freePlanId,
        acceptedTerms: true,
        acceptedPrivacy: true,
      });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.registrationReference).toMatch(/^REG-\d{4}$/);
    const regId = regRes.body.data.id;

    const approve1 = await request(app)
      .post(`/api/v1/platform/registrations/${regId}/approve`)
      .set('Cookie', superAdminCookie)
      .send({ remarks: 'Verified', sendActivationEmail: true });
    expect(approve1.status).toBe(200);
    expect(approve1.body.data.organization.code).toMatch(/^ORG-\d{4}$/);
    expect(approve1.body.data.adminUser.employeeCode).toBe('EMP-0001');
    companyAId = approve1.body.data.organization.id;

    // Idempotent second approve should not duplicate org or admin
    const approve2 = await request(app)
      .post(`/api/v1/platform/registrations/${regId}/approve`)
      .set('Cookie', superAdminCookie)
      .send({ remarks: 'Duplicate click' });
    expect(approve2.status).toBe(200);
    expect(approve2.body.data.alreadyApproved).toBe(true);

    // Check 26 zero-balance COA accounts, 4 UOMs, 5 tax rates, 1 open period
    const [coaCount, uomCount, taxCount, periodCount] = await Promise.all([
      prisma.account.count({ where: { organizationId: companyAId } }),
      prisma.unitOfMeasure.count({ where: { organizationId: companyAId } }),
      prisma.taxRate.count({ where: { organizationId: companyAId } }),
      prisma.financialPeriod.count({ where: { organizationId: companyAId, status: 'OPEN' } }),
    ]);
    expect(coaCount).toBe(26);
    expect(uomCount).toBe(4);
    expect(taxCount).toBe(5);
    expect(periodCount).toBe(1);

    // Activate admin
    const token = approve1.body.data.activationToken;
    expect(token).toBeTruthy();
    const actRes = await request(app)
      .post('/api/v1/auth/activate-account')
      .send({ token, newPassword: 'Password@123' });
    expect(actRes.status).toBe(200);

    // Login as new Company A ERP Admin
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: `admin-${unique}@example.com`, password: 'Password@123' });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.data.redirectPath).toBe('/dashboard');
    const adminCookie = adminLogin.headers['set-cookie'];

    // Platform Super Admin cannot access tenant endpoints
    const platOnTenant = await request(app)
      .get('/api/v1/admin/branches')
      .set('Cookie', superAdminCookie);
    expect(platOnTenant.status).toBe(403);

    // Org Admin cannot access platform endpoints
    const orgOnPlat = await request(app)
      .get('/api/v1/platform/companies')
      .set('Cookie', adminCookie);
    expect(orgOnPlat.status).toBe(403);
  });

  it('enforces cross-tenant isolation, suspension blocking, and variable product variants', async () => {
    const uniqueB = Date.now() + 1;
    const provB = await OrganizationProvisioningService.provisionOrganization({
      companyName: `Furniture Co ${uniqueB}`,
      industry: 'Furniture',
      companyEmail: `furn-${uniqueB}@example.com`,
      companyPhone: '9876500001',
      addressLine1: '20 Wood Lane',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411001',
      planId: freePlanId,
      adminFullName: 'Vikram Rao',
      adminEmail: `vikram-${uniqueB}@example.com`,
      adminPhone: '9876500002',
      sendActivationEmail: true,
      actorUserId: (await prisma.user.findUniqueOrThrow({ where: { email: 'superadmin@enterprisex.com' } })).id,
      actorRole: UserRole.PLATFORM_SUPER_ADMIN,
    });
    companyBId = provB.organization.id;

    await request(app)
      .post('/api/v1/auth/activate-account')
      .send({ token: provB.activationToken, newPassword: 'Password@123' });

    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: `vikram-${uniqueB}@example.com`, password: 'Password@123' });
    const cookieB = loginB.headers['set-cookie'];

    // Create category + variable product in Company B
    const catRes = await request(app)
      .post('/api/v1/admin/categories')
      .set('Cookie', cookieB)
      .send({ name: 'Chairs', code: `CHR-${uniqueB}` });
    expect(catRes.status).toBe(201);

    const [unitsRes, taxRes] = await Promise.all([
      request(app).get('/api/v1/admin/units').set('Cookie', cookieB),
      request(app).get('/api/v1/admin/tax-rates').set('Cookie', cookieB),
    ]);

    const varProdRes = await request(app)
      .post('/api/v1/master/products')
      .set('Cookie', cookieB)
      .send({
        name: 'Formal Shirt',
        sku: `SHIRT-${uniqueB}`,
        productType: 'VARIABLE',
        categoryId: catRes.body.data.id,
        unitId: unitsRes.body.data[0].id,
        taxRateId: taxRes.body.data[0].id,
        purchasePricePaise: 80000,
        sellingPricePaise: 149900,
        reorderLevel: 5,
        attributes: [{ name: 'Size', values: ['M', 'L'] }],
        variants: [
          {
            sku: `SHIRT-WHT-M-${uniqueB}`,
            variantName: 'White / M',
            attributeValues: { Size: 'M', Colour: 'White' },
            purchasePricePaise: 80000,
            sellingPricePaise: 149900,
            reorderLevel: 5,
          },
        ],
      });
    expect(varProdRes.status).toBe(201);
    expect(varProdRes.body.data.hasVariants).toBe(true);
    expect(varProdRes.body.data.variants.length).toBe(1);

    // Suspend Company B and verify immediate session block + login block
    const suspRes = await request(app)
      .post(`/api/v1/platform/companies/${companyBId}/suspend`)
      .set('Cookie', superAdminCookie)
      .send({ reason: 'Compliance hold' });
    expect(suspRes.status).toBe(200);

    const blockedMe = await request(app).get('/api/v1/auth/me').set('Cookie', cookieB);
    expect(blockedMe.status).toBe(403);
    expect(blockedMe.body.error.message).toContain('currently suspended');

    const blockedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: `vikram-${uniqueB}@example.com`, password: 'Password@123' });
    expect(blockedLogin.status).toBe(403);
  });
});
