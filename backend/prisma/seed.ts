import { PrismaClient, UserRole, AccountType, PaymentTerms, CustomerType, ApprovalTransactionType, StockMovementType, JournalStatus, FinancialPeriodStatus, RecordStatus, AccountStatus, InvitationStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (process.env.ENABLE_DEMO_SEED !== 'true') {
    console.log('ENABLE_DEMO_SEED is not true. Skipping demo seed.');
    return;
  }

  const demoPassword = process.env.DEMO_SEED_PASSWORD;
  if (!demoPassword) {
    throw new Error('DEMO_SEED_PASSWORD must be set when ENABLE_DEMO_SEED=true');
  }
  const passwordHash = await bcrypt.hash(demoPassword, 10);

  // 1. Organization
  const org = await prisma.organization.upsert({
    where: { code: 'EX-DEMO' },
    update: {},
    create: {
      name: 'EnterpriseX Demo Company',
      legalName: 'EnterpriseX Demo Company Pvt. Ltd.',
      code: 'EX-DEMO',
      email: 'info@enterprisex.com',
      phone: '+91-731-4000100',
      gstin: '23AAACE1234F1Z5',
      pan: 'AAACE1234F',
      addressLine1: '101 Vijay Nagar Business Park',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pinCode: '452010',
      country: 'India',
      baseCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStart: 4,
      status: RecordStatus.ACTIVE,
    },
  });

  // 2. Branches
  const br1 = await prisma.branch.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'BR-001' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'BR-001',
      name: 'Head Office, Indore',
      email: 'indore@enterprisex.com',
      phone: '+91-731-4000101',
      addressLine1: '101 Vijay Nagar Business Park',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pinCode: '452010',
      status: RecordStatus.ACTIVE,
    },
  });

  const br2 = await prisma.branch.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'BR-002' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'BR-002',
      name: 'Bhopal Branch',
      email: 'bhopal@enterprisex.com',
      phone: '+91-755-4000202',
      addressLine1: '45 MP Nagar Zone II',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      pinCode: '462011',
      status: RecordStatus.ACTIVE,
    },
  });

  // 3. Departments
  const deptSpecs = [
    { code: 'DEPT-ADM', name: 'Administration' },
    { code: 'DEPT-PRC', name: 'Procurement' },
    { code: 'DEPT-WHS', name: 'Warehouse' },
    { code: 'DEPT-SLS', name: 'Sales' },
    { code: 'DEPT-FIN', name: 'Finance' },
  ];
  const departments: Record<string, string> = {};
  for (const d of deptSpecs) {
    const dept = await prisma.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: d.code } },
      update: {},
      create: {
        organizationId: org.id,
        branchId: br1.id,
        code: d.code,
        name: d.name,
        status: RecordStatus.ACTIVE,
      },
    });
    departments[d.name] = dept.id;
  }

  // 4. Warehouses
  const wh1 = await prisma.warehouse.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'WH-001' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: br1.id,
      code: 'WH-001',
      name: 'Main Warehouse, Indore',
      address: 'Plot 12, Dewas Naka Industrial Area',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pinCode: '452010',
      contactNumber: '+91-731-4000301',
      status: RecordStatus.ACTIVE,
    },
  });

  const wh2 = await prisma.warehouse.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'WH-002' } },
    update: {},
    create: {
      organizationId: org.id,
      branchId: br2.id,
      code: 'WH-002',
      name: 'Secondary Warehouse, Bhopal',
      address: 'Plot 8, Govindpura Industrial Area',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      pinCode: '462023',
      contactNumber: '+91-755-4000302',
      status: RecordStatus.ACTIVE,
    },
  });

  // 5. Six Primary Demo Users
  const demoUsers = [
    {
      email: 'admin@enterprisex.com',
      fullName: 'Admin',
      employeeCode: 'EMP-0001',
      role: UserRole.ERP_ADMIN,
      dept: 'Administration',
      approvalLimitPaise: null,
    },
    {
      email: 'procurement@enterprisex.com',
      fullName: 'Rahul Sharma',
      employeeCode: 'EMP-0002',
      role: UserRole.PROCUREMENT_OFFICER,
      dept: 'Procurement',
      approvalLimitPaise: null,
    },
    {
      email: 'warehouse@enterprisex.com',
      fullName: 'Amit Verma',
      employeeCode: 'EMP-0003',
      role: UserRole.WAREHOUSE_OPERATOR,
      dept: 'Warehouse',
      approvalLimitPaise: null,
    },
    {
      email: 'sales@enterprisex.com',
      fullName: 'Priya Singh',
      employeeCode: 'EMP-0004',
      role: UserRole.SALES_USER,
      dept: 'Sales',
      approvalLimitPaise: null,
    },
    {
      email: 'finance@enterprisex.com',
      fullName: 'Neha Gupta',
      employeeCode: 'EMP-0005',
      role: UserRole.FINANCE_OFFICER,
      dept: 'Finance',
      approvalLimitPaise: null,
    },
    {
      email: 'manager@enterprisex.com',
      fullName: 'Rajesh Kumar',
      employeeCode: 'EMP-0006',
      role: UserRole.DEPARTMENT_MANAGER,
      dept: 'Administration',
      approvalLimitPaise: 100000000, // ₹10,00,000
    },
  ];

  const userIds: Record<string, string> = {};
  for (const u of demoUsers) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        organizationId: org.id,
        employeeCode: u.employeeCode,
        fullName: u.fullName,
        email: u.email,
        phone: '+91-9826000000',
        passwordHash,
        role: u.role,
        primaryBranchId: br1.id,
        primaryDepartmentId: departments[u.dept],
        approvalLimitPaise: u.approvalLimitPaise,
        accountStatus: AccountStatus.ACTIVE,
        invitationStatus: InvitationStatus.ACCEPTED,
      },
    });
    userIds[u.role] = user.id;

    // Grant branch access
    for (const bId of [br1.id, br2.id]) {
      await prisma.userBranchAccess.upsert({
        where: { userId_branchId: { userId: user.id, branchId: bId } },
        update: {},
        create: { userId: user.id, branchId: bId },
      });
    }

    // Grant department access (manager & admin get all departments)
    const deptIdsToGrant =
      u.role === UserRole.ERP_ADMIN || u.role === UserRole.DEPARTMENT_MANAGER
        ? Object.values(departments)
        : [departments[u.dept]];
    for (const dId of deptIdsToGrant) {
      await prisma.userDepartmentAccess.upsert({
        where: { userId_departmentId: { userId: user.id, departmentId: dId } },
        update: {},
        create: { userId: user.id, departmentId: dId },
      });
    }

    // Grant warehouse access to warehouse operator, admin, manager
    if (
      u.role === UserRole.WAREHOUSE_OPERATOR ||
      u.role === UserRole.ERP_ADMIN ||
      u.role === UserRole.DEPARTMENT_MANAGER
    ) {
      for (const wId of [wh1.id, wh2.id]) {
        await prisma.userWarehouseAccess.upsert({
          where: { userId_warehouseId: { userId: user.id, warehouseId: wId } },
          update: {},
          create: { userId: user.id, warehouseId: wId },
        });
      }
    }
  }

  // 6. Units of Measure
  const unitsData = [
    { name: 'Pieces', symbol: 'PCS', allowsFractionalQuantity: false },
    { name: 'Kilogram', symbol: 'KG', allowsFractionalQuantity: true },
    { name: 'Box', symbol: 'BOX', allowsFractionalQuantity: false },
    { name: 'Litre', symbol: 'LTR', allowsFractionalQuantity: true },
  ];
  const units: Record<string, string> = {};
  for (const unit of unitsData) {
    const rec = await prisma.unitOfMeasure.upsert({
      where: { organizationId_symbol: { organizationId: org.id, symbol: unit.symbol } },
      update: {},
      create: { organizationId: org.id, ...unit, status: RecordStatus.ACTIVE },
    });
    units[unit.symbol] = rec.id;
  }

  // 7. Tax Rates
  const taxRatesData = [
    { name: 'GST 0%', code: 'GST-0', percentage: 0 },
    { name: 'GST 5%', code: 'GST-5', percentage: 5 },
    { name: 'GST 12%', code: 'GST-12', percentage: 12 },
    { name: 'GST 18%', code: 'GST-18', percentage: 18 },
    { name: 'GST 28%', code: 'GST-28', percentage: 28 },
  ];
  const taxRates: Record<string, string> = {};
  for (const t of taxRatesData) {
    const rec = await prisma.taxRate.upsert({
      where: { organizationId_code: { organizationId: org.id, code: t.code } },
      update: {},
      create: {
        organizationId: org.id,
        name: t.name,
        code: t.code,
        percentage: t.percentage,
        taxType: 'GST',
        status: RecordStatus.ACTIVE,
      },
    });
    taxRates[t.code] = rec.id;
  }

  // 8. Product Categories
  const catSpecs = [
    { name: 'Office Furniture', code: 'CAT-FURN' },
    { name: 'Computer Accessories', code: 'CAT-COMP' },
    { name: 'Stationery', code: 'CAT-STAT' },
  ];
  const categories: Record<string, string> = {};
  for (const c of catSpecs) {
    const rec = await prisma.productCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: c.code } },
      update: {},
      create: { organizationId: org.id, name: c.name, code: c.code, status: RecordStatus.ACTIVE },
    });
    categories[c.name] = rec.id;
  }

  // 9. Chart of Accounts (26 seeded accounts)
  const coaSpecs: Array<{
    code: string;
    name: string;
    type: AccountType;
    normal: string;
    control?: boolean;
    manual?: boolean;
  }> = [
    { code: '1000', name: 'Cash', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '1010', name: 'Bank', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '1100', name: 'Accounts Receivable', type: AccountType.ASSET, normal: 'DEBIT', control: true, manual: false },
    { code: '1200', name: 'Inventory', type: AccountType.ASSET, normal: 'DEBIT', control: true, manual: false },
    { code: '1210', name: 'Inventory In Transit', type: AccountType.ASSET, normal: 'DEBIT', control: true, manual: false },
    { code: '1300', name: 'Input CGST', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '1310', name: 'Input SGST', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '1320', name: 'Input IGST', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '1400', name: 'Payment Gateway Clearing', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '1500', name: 'Vendor Advances', type: AccountType.ASSET, normal: 'DEBIT' },
    { code: '2000', name: 'Accounts Payable', type: AccountType.LIABILITY, normal: 'CREDIT', control: true, manual: false },
    { code: '2100', name: 'Goods Received Not Invoiced', type: AccountType.LIABILITY, normal: 'CREDIT', control: true, manual: false },
    { code: '2200', name: 'Output CGST', type: AccountType.LIABILITY, normal: 'CREDIT' },
    { code: '2210', name: 'Output SGST', type: AccountType.LIABILITY, normal: 'CREDIT' },
    { code: '2220', name: 'Output IGST', type: AccountType.LIABILITY, normal: 'CREDIT' },
    { code: '2300', name: 'Customer Advances', type: AccountType.LIABILITY, normal: 'CREDIT' },
    { code: '3000', name: 'Opening Equity', type: AccountType.EQUITY, normal: 'CREDIT' },
    { code: '3100', name: 'Retained Earnings', type: AccountType.EQUITY, normal: 'CREDIT' },
    { code: '4000', name: 'Sales Revenue', type: AccountType.REVENUE, normal: 'CREDIT' },
    { code: '4100', name: 'Sales Returns', type: AccountType.REVENUE, normal: 'DEBIT' },
    { code: '5000', name: 'Cost of Goods Sold', type: AccountType.EXPENSE, normal: 'DEBIT' },
    { code: '5100', name: 'Inventory Adjustment', type: AccountType.EXPENSE, normal: 'DEBIT' },
    { code: '5200', name: 'Purchase Price Variance', type: AccountType.EXPENSE, normal: 'DEBIT' },
    { code: '5300', name: 'Operating Expenses', type: AccountType.EXPENSE, normal: 'DEBIT' },
    { code: '5400', name: 'Payment Processing Fees', type: AccountType.EXPENSE, normal: 'DEBIT' },
    { code: '5500', name: 'Rounding Differences', type: AccountType.EXPENSE, normal: 'DEBIT' },
  ];

  const accounts: Record<string, string> = {};
  for (const a of coaSpecs) {
    const rec = await prisma.account.upsert({
      where: { organizationId_code: { organizationId: org.id, code: a.code } },
      update: {},
      create: {
        organizationId: org.id,
        code: a.code,
        name: a.name,
        accountType: a.type,
        normalBalance: a.normal,
        isControlAccount: a.control ?? false,
        allowManualPosting: a.manual ?? true,
        status: RecordStatus.ACTIVE,
      },
    });
    accounts[a.code] = rec.id;
  }

  // 10. Vendors
  const v1 = await prisma.vendor.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'VND-0001' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'VND-0001',
      name: 'ABC Suppliers',
      contactPerson: 'Ramesh',
      email: 'vendor1@example.com',
      phone: '+91-9826011111',
      addressLine1: '12 Palasia Road',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pinCode: '452001',
      country: 'India',
      paymentTerms: PaymentTerms.NET_30,
      status: RecordStatus.ACTIVE,
    },
  });

  await prisma.vendor.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'VND-0002' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'VND-0002',
      name: 'XYZ Distributors',
      contactPerson: 'Suresh',
      email: 'vendor2@example.com',
      phone: '+91-9826022222',
      addressLine1: '88 Arera Colony',
      city: 'Bhopal',
      state: 'Madhya Pradesh',
      pinCode: '462016',
      country: 'India',
      paymentTerms: PaymentTerms.NET_15,
      status: RecordStatus.ACTIVE,
    },
  });

  // 11. Customers
  await prisma.customer.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'CUS-0001' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'CUS-0001',
      name: 'Sharma Enterprises',
      customerType: CustomerType.BUSINESS,
      contactPerson: 'Vikram Sharma',
      email: 'customer1@example.com',
      phone: '+91-9826033333',
      billingAddress1: '24 MG Road',
      billingCity: 'Indore',
      billingState: 'Madhya Pradesh',
      billingPinCode: '452001',
      shippingAddress1: '24 MG Road',
      shippingCity: 'Indore',
      shippingState: 'Madhya Pradesh',
      shippingPinCode: '452001',
      paymentTerms: PaymentTerms.NET_30,
      status: RecordStatus.ACTIVE,
    },
  });

  await prisma.customer.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'CUS-0002' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'CUS-0002',
      name: 'Verma Traders',
      customerType: CustomerType.BUSINESS,
      email: 'customer2@example.com',
      phone: '+91-9826044444',
      billingAddress1: '19 New Market',
      billingCity: 'Bhopal',
      billingState: 'Madhya Pradesh',
      billingPinCode: '462003',
      shippingAddress1: '19 New Market',
      shippingCity: 'Bhopal',
      shippingState: 'Madhya Pradesh',
      shippingPinCode: '462003',
      paymentTerms: PaymentTerms.IMMEDIATE,
      status: RecordStatus.ACTIVE,
    },
  });

  // 12. Products & Opening Inventory
  const productSpecs = [
    {
      sku: 'PRD-001',
      name: 'Office Chair',
      category: 'Office Furniture',
      purchasePricePaise: 200000,
      sellingPricePaise: 300000,
      taxCode: 'GST-18',
      reorderLevel: 5,
      openingQty: 10,
    },
    {
      sku: 'PRD-002',
      name: 'Office Table',
      category: 'Office Furniture',
      purchasePricePaise: 400000,
      sellingPricePaise: 600000,
      taxCode: 'GST-18',
      reorderLevel: 3,
      openingQty: 5,
    },
    {
      sku: 'PRD-003',
      name: 'USB Keyboard',
      category: 'Computer Accessories',
      purchasePricePaise: 50000,
      sellingPricePaise: 80000,
      taxCode: 'GST-18',
      reorderLevel: 10,
      openingQty: 20,
    },
    {
      sku: 'PRD-004',
      name: 'Wireless Mouse',
      category: 'Computer Accessories',
      purchasePricePaise: 40000,
      sellingPricePaise: 65000,
      taxCode: 'GST-18',
      reorderLevel: 10,
      openingQty: 20,
    },
    {
      sku: 'PRD-005',
      name: 'A4 Notebook',
      category: 'Stationery',
      purchasePricePaise: 5000,
      sellingPricePaise: 8000,
      taxCode: 'GST-12',
      reorderLevel: 20,
      openingQty: 50,
    },
  ];

  const productIds: Record<string, string> = {};
  for (const p of productSpecs) {
    const prod = await prisma.product.upsert({
      where: { organizationId_sku: { organizationId: org.id, sku: p.sku } },
      update: {},
      create: {
        organizationId: org.id,
        sku: p.sku,
        name: p.name,
        categoryId: categories[p.category],
        unitId: units['PCS'],
        taxRateId: taxRates[p.taxCode],
        purchasePricePaise: p.purchasePricePaise,
        sellingPricePaise: p.sellingPricePaise,
        currency: 'INR',
        trackInventory: true,
        reorderLevel: p.reorderLevel,
        preferredVendorId: v1.id,
        inventoryAccountId: accounts['1200'],
        revenueAccountId: accounts['4000'],
        cogsAccountId: accounts['5000'],
        status: RecordStatus.ACTIVE,
      },
    });
    productIds[p.sku] = prod.id;

    // Main Warehouse opening balance (idempotent)
    const existingWh1Bal = await prisma.inventoryBalance.findFirst({
      where: { organizationId: org.id, productId: prod.id, variantId: null, warehouseId: wh1.id },
    });
    if (!existingWh1Bal) {
      await prisma.inventoryBalance.create({
        data: {
          organizationId: org.id,
          productId: prod.id,
          variantId: null,
          warehouseId: wh1.id,
          onHandQuantity: p.openingQty,
          reservedQuantity: 0,
          inTransitQuantity: 0,
          averageUnitCostPaise: p.purchasePricePaise,
          carryingValuePaise: p.openingQty * p.purchasePricePaise,
        },
      });
    }

    // Secondary Warehouse zero balance
    const existingWh2Bal = await prisma.inventoryBalance.findFirst({
      where: { organizationId: org.id, productId: prod.id, variantId: null, warehouseId: wh2.id },
    });
    if (!existingWh2Bal) {
      await prisma.inventoryBalance.create({
        data: {
          organizationId: org.id,
          productId: prod.id,
          variantId: null,
          warehouseId: wh2.id,
          onHandQuantity: 0,
          reservedQuantity: 0,
          inTransitQuantity: 0,
          averageUnitCostPaise: 0,
          carryingValuePaise: 0,
        },
      });
    }
  }

  // 13. Financial Period (April-March)
  const now = new Date();
  const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const fyLabel = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;
  const period = await prisma.financialPeriod.upsert({
    where: { organizationId_name: { organizationId: org.id, name: fyLabel } },
    update: {},
    create: {
      organizationId: org.id,
      name: fyLabel,
      fiscalYear: fyLabel,
      startDate: new Date(Date.UTC(fyStartYear, 3, 1)),
      endDate: new Date(Date.UTC(fyStartYear + 1, 2, 31, 23, 59, 59)),
      description: 'Default April to March Financial Period',
      status: FinancialPeriodStatus.OPEN,
    },
  });

  // 14. Opening Stock Movements & Opening Journal (idempotent)
  const existingOpeningJournal = await prisma.journalEntry.findUnique({
    where: { sourcePostingKey: 'SEED-OPENING-BALANCE' },
  });

  if (!existingOpeningJournal) {
    let movCounter = 1;
    for (const p of productSpecs) {
      await prisma.stockMovement.create({
        data: {
          organizationId: org.id,
          movementNumber: `MOV-OPEN-00${movCounter++}`,
          productId: productIds[p.sku],
          warehouseId: wh1.id,
          movementType: StockMovementType.OPENING_STOCK,
          referenceType: 'OPENING_BALANCE',
          referenceId: org.id,
          referenceNumber: 'OPENING-001',
          quantityIn: p.openingQty,
          quantityOut: 0,
          unitCostPaise: p.purchasePricePaise,
          movementValuePaise: p.openingQty * p.purchasePricePaise,
          runningBalance: p.openingQty,
          createdByUserId: userIds[UserRole.ERP_ADMIN],
        },
      });
    }

    // Opening Journal: Debit Inventory ₹60,500 (6,050,000 paise), Debit Bank ₹5,00,000 (50,000,000 paise), Credit Opening Equity ₹5,60,500 (56,050,000 paise)
    await prisma.journalEntry.create({
      data: {
        organizationId: org.id,
        journalNumber: 'JRN-0001',
        journalDate: new Date(Date.UTC(fyStartYear, 3, 1)),
        financialPeriodId: period.id,
        branchId: br1.id,
        referenceType: 'OPENING_BALANCE',
        referenceId: org.id,
        referenceNumber: 'OPENING-001',
        sourcePostingKey: 'SEED-OPENING-BALANCE',
        description: 'Opening Inventory and Bank Balance',
        totalDebitPaise: 56050000,
        totalCreditPaise: 56050000,
        status: JournalStatus.POSTED,
        isSystemGenerated: true,
        createdByUserId: userIds[UserRole.ERP_ADMIN],
        postedByUserId: userIds[UserRole.ERP_ADMIN],
        postedAt: new Date(),
        lines: {
          create: [
            {
              accountId: accounts['1200'],
              description: 'Opening Inventory Valuation (Main Warehouse)',
              debitPaise: 6050000,
              creditPaise: 0,
            },
            {
              accountId: accounts['1010'],
              description: 'Opening Bank Balance',
              debitPaise: 50000000,
              creditPaise: 0,
            },
            {
              accountId: accounts['3000'],
              description: 'Opening Equity Offset',
              debitPaise: 0,
              creditPaise: 56050000,
            },
          ],
        },
      },
    });
  }

  // 15. Department Budget (Procurement Annual Budget: ₹10,00,000)
  const existingBudget = await prisma.departmentBudget.findFirst({
    where: { organizationId: org.id, name: 'Procurement Annual Budget' },
  });
  if (!existingBudget) {
    await prisma.departmentBudget.create({
      data: {
        organizationId: org.id,
        name: 'Procurement Annual Budget',
        fiscalYear: fyLabel,
        branchId: br1.id,
        departmentId: departments['Procurement'],
        category: 'PROCUREMENT',
        allocatedPaise: 100000000, // ₹10,00,000
        committedPaise: 0,
        actualPaise: 0,
        startDate: period.startDate,
        endDate: period.endDate,
        description: 'Annual procurement operating budget',
        status: RecordStatus.ACTIVE,
      },
    });
  }

  // 16. Approval Rules (1 rule per transaction type, up to ₹10,00,000)
  const ruleTypes: ApprovalTransactionType[] = [
    ApprovalTransactionType.PURCHASE_REQUISITION,
    ApprovalTransactionType.PURCHASE_ORDER,
    ApprovalTransactionType.SALES_ORDER,
    ApprovalTransactionType.VENDOR_PAYMENT,
    ApprovalTransactionType.MANUAL_JOURNAL,
    ApprovalTransactionType.STOCK_ADJUSTMENT,
    ApprovalTransactionType.CREDIT_NOTE,
    ApprovalTransactionType.BUDGET_REVISION,
  ];
  for (const txType of ruleTypes) {
    const existingRule = await prisma.approvalRule.findFirst({
      where: { organizationId: org.id, transactionType: txType },
    });
    if (!existingRule) {
      await prisma.approvalRule.create({
        data: {
          organizationId: org.id,
          name: `Standard ${txType.replace(/_/g, ' ')} Approval`,
          transactionType: txType,
          minAmountPaise: 0,
          maxAmountPaise: 100000000, // ₹10,00,000
          isActive: true,
          description: 'Department Manager approval required up to ₹10,00,000',
          steps: {
            create: [
              {
                sequence: 1,
                approverRole: UserRole.DEPARTMENT_MANAGER,
                requiredApprovals: 1,
              },
            ],
          },
        },
      });
    }
  }

  // 17. Document Sequences (so manual creations never collide)
  const seqDefaults: Array<[string, number]> = [
    ['EMP', 6],
    ['VND', 2],
    ['CUS', 2],
    ['JRN', 1],
    ['PR', 0],
    ['PO', 0],
    ['GRN', 0],
    ['QTN', 0],
    ['SO', 0],
    ['SHP', 0],
    ['VIN', 0],
    ['SIN', 0],
    ['PAY', 0],
    ['ST', 0],
    ['ADJ', 0],
    ['PRT', 0],
    ['SRT', 0],
    ['CN', 0],
    ['APR', 0],
  ];
  for (const [prefix, lastNumber] of seqDefaults) {
    await prisma.documentSequence.upsert({
      where: {
        organizationId_prefix_fiscalYear: {
          organizationId: org.id,
          prefix,
          fiscalYear: 'ALL',
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        prefix,
        fiscalYear: 'ALL',
        lastNumber,
      },
    });
  }

  // 18. Default Prompt Version
  await prisma.promptVersion.upsert({
    where: { name_version: { name: 'erp-assistant-system', version: 'v1.0.0' } },
    update: {},
    create: {
      name: 'erp-assistant-system',
      version: 'v1.0.0',
      template:
        'You are the EnterpriseX ERP Assistant. Answer strictly using authorized organization data and cite source document numbers. Never invent monetary totals.',
      isActive: true,
    },
  });

  // 19. SaaS Platform: Free Demo Plan, Settings, Super Admin, and Demo Org Subscription
  const freePlan = await prisma.subscriptionPlan.upsert({
    where: { code: 'FREE-DEMO' },
    update: {},
    create: {
      name: 'Free Demo',
      code: 'FREE-DEMO',
      description: 'Default free demonstration plan for EnterpriseX SaaS evaluation.',
      billingInterval: 'FREE',
      pricePaise: 0,
      maxActiveStaff: 20,
      maxActiveBranches: 5,
      maxActiveWarehouses: 5,
      maxActiveProducts: 100,
      maxStorageMb: 500,
      aiEnabled: true,
      advancedReportsEnabled: true,
      displayOrder: 1,
      status: RecordStatus.ACTIVE,
    },
  });

  const existingPlatformSettings = await prisma.platformSettings.findFirst();
  if (!existingPlatformSettings) {
    await prisma.platformSettings.create({
      data: {
        platformName: 'EnterpriseX',
        supportEmail: process.env.EMAIL_FROM || 'support@enterprisex.local',
        defaultPlanId: freePlan.id,
        companyRegistrationEnabled: true,
        requireManualApproval: true,
        defaultTimezone: 'Asia/Kolkata',
        defaultCurrency: 'INR',
        aiPlatformEnabled: true,
        maintenanceMode: false,
      },
    });
  }

  for (const [prefix, lastNumber] of [
    ['REG', 0],
    ['ORG', 1],
    ['SUB', 1],
    ['PINV', 0],
  ] as Array<[string, number]>) {
    await prisma.platformSequence.upsert({
      where: { prefix },
      update: {},
      create: { prefix, lastNumber },
    });
  }

  const existingSub = await prisma.companySubscription.findFirst({
    where: { organizationId: org.id },
  });
  if (!existingSub) {
    await prisma.companySubscription.create({
      data: {
        subscriptionNumber: 'SUB-0001',
        organizationId: org.id,
        planId: freePlan.id,
        planNameSnapshot: freePlan.name,
        pricePaiseSnapshot: freePlan.pricePaise,
        billingInterval: freePlan.billingInterval,
        paymentStatus: 'PAID',
        status: 'ACTIVE',
      },
    });
  }

  const superAdminEmail = (process.env.PLATFORM_ADMIN_EMAIL || 'superadmin@enterprisex.com').toLowerCase();
  const superAdminPass = process.env.PLATFORM_ADMIN_PASSWORD || demoPassword;
  const superAdminHash = await bcrypt.hash(superAdminPass, 10);

  await prisma.user.upsert({
    where: { email: superAdminEmail },
    update: {},
    create: {
      organizationId: null,
      employeeCode: 'PLAT-0001',
      fullName: 'Platform Admin',
      email: superAdminEmail,
      phone: '+91-9000000000',
      passwordHash: superAdminHash,
      role: UserRole.PLATFORM_SUPER_ADMIN,
      accountStatus: AccountStatus.ACTIVE,
      invitationStatus: InvitationStatus.ACCEPTED,
    },
  });

  console.log('EnterpriseX demo seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
