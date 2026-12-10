import { Router } from 'express';
import { z } from 'zod';
import { CustomerType, PaymentTerms, RecordStatus, UserRole } from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { authenticate, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { encryptSensitive, maskAccountNumber } from '../../utils/crypto';
import { recordAuditEvent } from '../../utils/audit';

export const masterRouter = Router();
masterRouter.use(authenticate);

// ============================================================================
// VENDORS
// ============================================================================
masterRouter.get('/vendors', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const search = String(req.query.search || '').trim();
    const status = req.query.status ? String(req.query.status) : undefined;
    const activeOnly = req.query.activeOnly === 'true';

    const where = {
      organizationId: req.auth!.organizationId,
      ...(activeOnly ? { status: RecordStatus.ACTIVE } : status ? { status: status as RecordStatus } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { code: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [vendors, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { code: 'asc' },
        include: {
          vendorInvoices: {
            where: { status: { in: ['POSTED', 'PARTIALLY_PAID'] } },
            select: { outstandingPaise: true },
          },
        },
      }),
      prisma.vendor.count({ where }),
    ]);

    const items = vendors.map((v) => ({
      id: v.id,
      code: v.code,
      name: v.name,
      contactPerson: v.contactPerson,
      email: v.email,
      phone: v.phone,
      city: v.city,
      state: v.state,
      paymentTerms: v.paymentTerms,
      bankAccountMasked: v.bankAccountMasked,
      status: v.status,
      outstandingPayablePaise: v.vendorInvoices.reduce((s, inv) => s + inv.outstandingPaise, 0),
    }));

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

masterRouter.get('/vendors/:id', async (req, res, next) => {
  try {
    const vendor = await prisma.vendor.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        purchaseOrders: { orderBy: { createdAt: 'desc' }, take: 20 },
        vendorInvoices: { orderBy: { createdAt: 'desc' }, take: 20 },
        payments: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!vendor) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor not found.');
    const { bankAccountEncrypted: _enc, ...safeVendor } = vendor;
    return sendSuccess(res, safeVendor);
  } catch (err) {
    next(err);
  }
});

masterRouter.post(
  '/vendors',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        contactPerson: z.string().optional(),
        email: z.string().email(),
        phone: z.string().min(5),
        alternatePhone: z.string().optional(),
        gstin: z.string().optional(),
        pan: z.string().optional(),
        addressLine1: z.string().min(2),
        addressLine2: z.string().optional(),
        city: z.string().min(2),
        state: z.string().min(2),
        pinCode: z.string().min(4),
        country: z.string().default('India'),
        paymentTerms: z.nativeEnum(PaymentTerms).default(PaymentTerms.NET_30),
        creditLimitPaise: z.number().int().nonnegative().optional().nullable(),
        bankName: z.string().optional(),
        bankAccountHolder: z.string().optional(),
        bankAccountNumber: z.string().optional(),
        ifscCode: z.string().optional(),
        notes: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const code = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.VENDOR);
        const vendor = await tx.vendor.create({
          data: {
            organizationId: orgId,
            code,
            name: body.name.trim(),
            contactPerson: body.contactPerson || null,
            email: body.email.trim().toLowerCase(),
            phone: body.phone,
            alternatePhone: body.alternatePhone || null,
            gstin: body.gstin || null,
            pan: body.pan || null,
            addressLine1: body.addressLine1,
            addressLine2: body.addressLine2 || null,
            city: body.city,
            state: body.state,
            pinCode: body.pinCode,
            country: body.country,
            paymentTerms: body.paymentTerms,
            creditLimitPaise: body.creditLimitPaise ?? null,
            bankName: body.bankName || null,
            bankAccountHolder: body.bankAccountHolder || null,
            bankAccountEncrypted: body.bankAccountNumber ? encryptSensitive(body.bankAccountNumber) : null,
            bankAccountMasked: body.bankAccountNumber ? maskAccountNumber(body.bankAccountNumber) : null,
            ifscCode: body.ifscCode || null,
            notes: body.notes || null,
            status: RecordStatus.ACTIVE,
          },
        });
        await recordAuditEvent(tx, {
          organizationId: orgId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'VENDOR_CREATE',
          module: 'VENDORS',
          entityType: 'Vendor',
          entityId: vendor.id,
          entityReference: vendor.code,
          requestId: res.locals.requestId as string,
        });
        return vendor;
      });

      const { bankAccountEncrypted: _enc, ...safeVendor } = created;
      return sendSuccess(res, safeVendor, 'Vendor created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.patch(
  '/vendors/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2).optional(),
        contactPerson: z.string().optional().nullable(),
        email: z.string().email().optional(),
        phone: z.string().optional(),
        city: z.string().optional(),
        state: z.string().optional(),
        paymentTerms: z.nativeEnum(PaymentTerms).optional(),
        notes: z.string().optional().nullable(),
        status: z.nativeEnum(RecordStatus).optional(),
      });
      const body = schema.parse(req.body);
      const updated = await prisma.vendor.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: body,
      });
      if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor not found.');
      return sendSuccess(res, { id: String(req.params.id) }, 'Vendor updated.');
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.post(
  '/vendors/:id/archive',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      await prisma.vendor.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: { status: RecordStatus.ARCHIVED },
      });
      return sendSuccess(res, { id: String(req.params.id) }, 'Vendor archived.');
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.post(
  '/vendors/:id/restore',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      await prisma.vendor.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: { status: RecordStatus.ACTIVE },
      });
      return sendSuccess(res, { id: String(req.params.id) }, 'Vendor restored.');
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.delete(
  '/vendors/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.PROCUREMENT_OFFICER),
  async (req, res, next) => {
    try {
      const poCount = await prisma.purchaseOrder.count({ where: { vendorId: String(req.params.id) } });
      if (poCount > 0) {
        throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'This record is being used by existing transactions and cannot be deleted.');
      }
      await prisma.vendor.deleteMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      });
      return sendSuccess(res, null, 'Vendor deleted.');
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// CUSTOMERS
// ============================================================================
masterRouter.get('/customers', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const search = String(req.query.search || '').trim();
    const status = req.query.status ? String(req.query.status) : undefined;
    const activeOnly = req.query.activeOnly === 'true';

    const where = {
      organizationId: req.auth!.organizationId,
      ...(activeOnly ? { status: RecordStatus.ACTIVE } : status ? { status: status as RecordStatus } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { code: { contains: search, mode: 'insensitive' as const } },
              { email: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { code: 'asc' },
        include: {
          salesInvoices: {
            where: { status: { in: ['POSTED', 'SENT', 'PARTIALLY_PAID'] } },
            select: { outstandingPaise: true },
          },
        },
      }),
      prisma.customer.count({ where }),
    ]);

    const items = customers.map((c) => ({
      ...c,
      outstandingReceivablePaise: c.salesInvoices.reduce((s, inv) => s + inv.outstandingPaise, 0),
    }));

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

masterRouter.post(
  '/customers',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        customerType: z.nativeEnum(CustomerType).default(CustomerType.BUSINESS),
        contactPerson: z.string().optional(),
        email: z.string().email(),
        phone: z.string().min(5),
        gstin: z.string().optional(),
        billingAddress1: z.string().min(2),
        billingAddress2: z.string().optional(),
        billingCity: z.string().min(2),
        billingState: z.string().min(2),
        billingPinCode: z.string().min(4),
        billingCountry: z.string().default('India'),
        sameAsBilling: z.boolean().optional().default(true),
        shippingAddress1: z.string().optional(),
        shippingAddress2: z.string().optional(),
        shippingCity: z.string().optional(),
        shippingState: z.string().optional(),
        shippingPinCode: z.string().optional(),
        shippingCountry: z.string().default('India'),
        paymentTerms: z.nativeEnum(PaymentTerms).default(PaymentTerms.NET_30),
        creditLimitPaise: z.number().int().nonnegative().optional().nullable(),
        notes: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const code = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.CUSTOMER);
        return tx.customer.create({
          data: {
            organizationId: orgId,
            code,
            name: body.name.trim(),
            customerType: body.customerType,
            contactPerson: body.contactPerson || null,
            email: body.email.trim().toLowerCase(),
            phone: body.phone,
            gstin: body.gstin || null,
            billingAddress1: body.billingAddress1,
            billingAddress2: body.billingAddress2 || null,
            billingCity: body.billingCity,
            billingState: body.billingState,
            billingPinCode: body.billingPinCode,
            billingCountry: body.billingCountry,
            shippingAddress1: body.sameAsBilling ? body.billingAddress1 : (body.shippingAddress1 || body.billingAddress1),
            shippingAddress2: body.sameAsBilling ? (body.billingAddress2 || null) : (body.shippingAddress2 || null),
            shippingCity: body.sameAsBilling ? body.billingCity : (body.shippingCity || body.billingCity),
            shippingState: body.sameAsBilling ? body.billingState : (body.shippingState || body.billingState),
            shippingPinCode: body.sameAsBilling ? body.billingPinCode : (body.shippingPinCode || body.billingPinCode),
            shippingCountry: body.sameAsBilling ? body.billingCountry : body.shippingCountry,
            paymentTerms: body.paymentTerms,
            creditLimitPaise: body.creditLimitPaise ?? null,
            notes: body.notes || null,
          },
        });
      });

      return sendSuccess(res, created, 'Customer created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.patch(
  '/customers/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2).optional(),
        email: z.string().email().optional(),
        phone: z.string().optional(),
        paymentTerms: z.nativeEnum(PaymentTerms).optional(),
        status: z.nativeEnum(RecordStatus).optional(),
      });
      const body = schema.parse(req.body);
      await prisma.customer.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: body,
      });
      return sendSuccess(res, { id: String(req.params.id) }, 'Customer updated.');
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.post(
  '/customers/:id/archive',
  requireRoles(UserRole.ERP_ADMIN, UserRole.SALES_USER),
  async (req, res, next) => {
    try {
      await prisma.customer.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: { status: RecordStatus.ARCHIVED },
      });
      return sendSuccess(res, { id: String(req.params.id) }, 'Customer archived.');
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// PRODUCTS
// ============================================================================
masterRouter.get('/products', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const search = String(req.query.search || '').trim();
    const status = req.query.status ? String(req.query.status) : undefined;
    const activeOnly = req.query.activeOnly === 'true';

    const where = {
      organizationId: req.auth!.organizationId,
      ...(activeOnly ? { status: RecordStatus.ACTIVE } : status ? { status: status as RecordStatus } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { sku: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { sku: 'asc' },
        include: {
          category: { select: { id: true, name: true } },
          unit: { select: { id: true, name: true, symbol: true, allowsFractionalQuantity: true } },
          taxRate: { select: { id: true, name: true, code: true, percentage: true } },
          inventoryBalances: {
            select: { warehouseId: true, onHandQuantity: true, reservedQuantity: true },
          },
        },
      }),
      prisma.product.count({ where }),
    ]);

    const hideCost = req.auth!.role === UserRole.SALES_USER;
    const items = products.map((p) => {
      const totalOnHand = p.inventoryBalances.reduce((s, b) => s + Number(b.onHandQuantity), 0);
      const totalReserved = p.inventoryBalances.reduce((s, b) => s + Number(b.reservedQuantity), 0);
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        unit: p.unit,
        taxRate: { ...p.taxRate, percentage: Number(p.taxRate.percentage) },
        purchasePricePaise: hideCost ? undefined : p.purchasePricePaise,
        sellingPricePaise: p.sellingPricePaise,
        currency: p.currency,
        reorderLevel: Number(p.reorderLevel),
        availableStock: totalOnHand - totalReserved,
        onHandStock: totalOnHand,
        status: p.status,
      };
    });

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

masterRouter.post(
  '/products',
  requireRoles(UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        sku: z.string().min(2),
        categoryId: z.string().uuid(),
        unitId: z.string().uuid(),
        taxRateId: z.string().uuid(),
        description: z.string().optional(),
        hsnCode: z.string().optional(),
        purchasePricePaise: z.number().int().nonnegative(),
        sellingPricePaise: z.number().int().nonnegative(),
        trackInventory: z.boolean().default(true),
        reorderLevel: z.number().nonnegative().default(0),
        preferredVendorId: z.string().uuid().optional().nullable(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const sku = body.sku.trim().toUpperCase();

      const existing = await prisma.product.findUnique({
        where: { organizationId_sku: { organizationId: orgId, sku } },
      });
      if (existing) {
        throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Product SKU already exists.', {
          sku: 'Product SKU already exists.',
        });
      }

      const created = await prisma.product.create({
        data: {
          organizationId: orgId,
          sku,
          name: body.name.trim(),
          categoryId: body.categoryId,
          unitId: body.unitId,
          taxRateId: body.taxRateId,
          description: body.description || null,
          hsnCode: body.hsnCode || null,
          purchasePricePaise: body.purchasePricePaise,
          sellingPricePaise: body.sellingPricePaise,
          trackInventory: body.trackInventory,
          reorderLevel: body.reorderLevel,
          preferredVendorId: body.preferredVendorId || null,
          status: RecordStatus.ACTIVE,
        },
      });

      return sendSuccess(res, created, 'Product created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.patch(
  '/products/:id',
  requireRoles(UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2).optional(),
        description: z.string().optional().nullable(),
        purchasePricePaise: z.number().int().nonnegative().optional(),
        sellingPricePaise: z.number().int().nonnegative().optional(),
        reorderLevel: z.number().nonnegative().optional(),
        status: z.nativeEnum(RecordStatus).optional(),
      });
      const body = schema.parse(req.body);
      const updated = await prisma.product.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: body,
      });
      if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product not found.');
      return sendSuccess(res, { id: String(req.params.id) }, 'Product updated successfully.');
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.post('/products/:id/archive', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    await prisma.product.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: { status: RecordStatus.ARCHIVED },
    });
    return sendSuccess(res, { id: String(req.params.id) }, 'Product archived.');
  } catch (err) {
    next(err);
  }
});

masterRouter.post('/products/:id/restore', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    await prisma.product.updateMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      data: { status: RecordStatus.ACTIVE },
    });
    return sendSuccess(res, { id: String(req.params.id) }, 'Product restored.');
  } catch (err) {
    next(err);
  }
});

masterRouter.delete('/products/:id', requireRoles(UserRole.ERP_ADMIN), async (req, res, next) => {
  try {
    const [poLines, soLines, movements] = await Promise.all([
      prisma.purchaseOrderLine.count({ where: { productId: String(req.params.id) } }),
      prisma.salesOrderLine.count({ where: { productId: String(req.params.id) } }),
      prisma.stockMovement.count({ where: { productId: String(req.params.id) } }),
    ]);
    if (poLines > 0 || soLines > 0 || movements > 0) {
      throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'This record is being used by existing transactions and cannot be deleted.');
    }
    await prisma.product.deleteMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
    });
    return sendSuccess(res, null, 'Product deleted.');
  } catch (err) {
    next(err);
  }
});
