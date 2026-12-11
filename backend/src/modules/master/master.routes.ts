import { Router } from 'express';
import { z } from 'zod';
import { CustomerType, PaymentTerms, ProductType, RecordStatus, UserRole } from '@prisma/client';
import { DOC_PREFIXES, ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { encryptSensitive, maskAccountNumber } from '../../utils/crypto';
import { recordAuditEvent } from '../../utils/audit';
import { assertPlanLimit } from '../../utils/planLimits';

export const masterRouter = Router();
masterRouter.use(authenticate);

const normalizeAttributeValues = (values: Record<string, string>) =>
  JSON.stringify(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)));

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
              select: { warehouseId: true, variantId: true, onHandQuantity: true, reservedQuantity: true },
            },
            attributes: { include: { values: true } },
            variants: {
              include: {
                inventoryBalances: {
                  select: { warehouseId: true, onHandQuantity: true, reservedQuantity: true },
                },
              },
              orderBy: { sku: 'asc' },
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
        productType: p.productType,
        hasVariants: p.hasVariants,
        category: p.category,
        unit: p.unit,
        taxRate: { ...p.taxRate, percentage: Number(p.taxRate.percentage) },
        description: p.description,
        hsnCode: p.hsnCode,
        imageDocumentId: p.imageDocumentId,
        purchasePricePaise: hideCost ? undefined : p.purchasePricePaise,
        sellingPricePaise: p.sellingPricePaise,
        currency: p.currency,
        reorderLevel: Number(p.reorderLevel),
        trackInventory: p.trackInventory,
        availableStock: totalOnHand - totalReserved,
        onHandStock: totalOnHand,
        status: p.status,
        attributes: p.attributes,
        variants: p.variants.map((v) => {
          const vOnHand = v.inventoryBalances.reduce((s, b) => s + Number(b.onHandQuantity), 0);
          const vReserved = v.inventoryBalances.reduce((s, b) => s + Number(b.reservedQuantity), 0);
          return {
            id: v.id,
            sku: v.sku,
            variantName: v.variantName,
            attributeValues: v.attributeValuesJson,
            purchasePricePaise: hideCost ? undefined : v.purchasePricePaise,
            sellingPricePaise: v.sellingPricePaise,
            reorderLevel: Number(v.reorderLevel),
            barcode: v.barcode,
            imageDocumentId: v.imageDocumentId,
            status: v.status,
            onHandStock: vOnHand,
            availableStock: vOnHand - vReserved,
          };
        }),
      };
    });

    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

masterRouter.get('/products/:id', async (req, res, next) => {
  try {
    const product = await prisma.product.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        category: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true, symbol: true, allowsFractionalQuantity: true } },
        taxRate: { select: { id: true, name: true, code: true, percentage: true } },
        attributes: { include: { values: true } },
        variants: {
          include: {
            inventoryBalances: {
              include: { warehouse: { select: { id: true, code: true, name: true } } },
            },
          },
          orderBy: { sku: 'asc' },
        },
        inventoryBalances: {
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            variant: { select: { id: true, sku: true, variantName: true } },
          },
        },
      },
    });
    if (!product) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product not found.');
    if (req.auth!.role === UserRole.SALES_USER) {
      return sendSuccess(res, {
        ...product,
        purchasePricePaise: undefined,
        variants: product.variants.map((variant) => ({
          ...variant,
          purchasePricePaise: undefined,
        })),
      });
    }
    return sendSuccess(res, product);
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
        productType: z.nativeEnum(ProductType).default(ProductType.SIMPLE),
        categoryId: z.string().uuid(),
        unitId: z.string().uuid(),
        taxRateId: z.string().uuid(),
        description: z.string().optional(),
        hsnCode: z.string().optional(),
        purchasePricePaise: z.number().int().nonnegative().optional().default(0),
        sellingPricePaise: z.number().int().nonnegative(),
        trackInventory: z.boolean().default(true),
        reorderLevel: z.number().nonnegative().default(0),
        preferredVendorId: z.string().uuid().optional().nullable(),
        imageDocumentId: z.string().uuid().optional().nullable(),
        attributes: z
          .array(
            z.object({
              name: z.string().min(1),
              values: z.array(z.string().min(1)).min(1),
            })
          )
          .optional()
          .default([]),
        variants: z
          .array(
            z.object({
              sku: z.string().min(2),
              variantName: z.string().min(1),
              attributeValues: z.record(z.string(), z.string()),
              purchasePricePaise: z.number().int().nonnegative(),
              sellingPricePaise: z.number().int().nonnegative(),
              reorderLevel: z.number().nonnegative().default(0),
              barcode: z.string().optional().nullable(),
              imageDocumentId: z.string().uuid().optional().nullable(),
            })
          )
          .optional()
          .default([]),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      await assertPlanLimit(orgId, 'PRODUCT');
      const sku = body.sku.trim().toUpperCase();

      const existing = await prisma.product.findUnique({
        where: { organizationId_sku: { organizationId: orgId, sku } },
      });
      if (existing) {
        throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Product SKU already exists.', {
          sku: 'Product SKU already exists.',
        });
      }

      if (body.productType === ProductType.VARIABLE) {
        if (body.variants.length === 0) {
          throw new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Variable products must include at least one variant.'
          );
        }
        const skuSet = new Set<string>();
        const comboSet = new Set<string>();
        const attributeNames = body.attributes.map((attribute) => attribute.name.trim());
        const normalizedAttributeNames = attributeNames.map((name) => name.toLowerCase());
        if (attributeNames.some((name) => !name) || new Set(normalizedAttributeNames).size !== attributeNames.length) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Product attribute names must be non-empty and unique.');
        }
        for (const attribute of body.attributes) {
          const normalizedValues = attribute.values.map((value) => value.trim().toLowerCase());
          if (normalizedValues.some((value) => !value) || new Set(normalizedValues).size !== normalizedValues.length) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Product attribute values must be non-empty and unique.');
          }
        }
        for (const v of body.variants) {
          const vSku = v.sku.trim().toUpperCase();
          if (vSku.length < 2 || vSku === sku) {
            throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Variant SKU must be unique and different from the product SKU.');
          }
          if (skuSet.has(vSku)) {
            throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, `Duplicate variant SKU ${vSku} in request.`);
          }
          skuSet.add(vSku);
          const comboKey = normalizeAttributeValues(v.attributeValues);
          if (comboSet.has(comboKey)) {
            throw new AppError(409, ERROR_CODES.CONFLICT, 'Duplicate attribute combination in variants.');
          }
          comboSet.add(comboKey);
          if (Object.keys(v.attributeValues).length !== body.attributes.length ||
            Object.entries(v.attributeValues).some(([name, value]) => {
              const attribute = body.attributes.find((candidate) => candidate.name.trim() === name);
              return !attribute || !attribute.values.some((candidate) => candidate.trim() === value);
            })) {
            throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Each variant must use a valid value for every product attribute.');
          }
        }
        const existingVariants = await prisma.productVariant.findMany({
          where: { organizationId: orgId, sku: { in: Array.from(skuSet) } },
          select: { sku: true },
        });
        if (existingVariants.length > 0) {
          throw new AppError(
            409,
            ERROR_CODES.DUPLICATE_SKU,
            `Variant SKU ${existingVariants[0].sku} already exists.`
          );
        }
        const duplicateProductSku = await prisma.product.findFirst({
          where: { organizationId: orgId, sku: { in: Array.from(skuSet) } },
          select: { sku: true },
        });
        if (duplicateProductSku) {
          throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, `SKU ${duplicateProductSku.sku} already exists.`);
        }
      }
      const documentIds = Array.from(new Set([
        ...(body.imageDocumentId ? [body.imageDocumentId] : []),
        ...body.variants.flatMap((variant) => variant.imageDocumentId ? [variant.imageDocumentId] : []),
      ]));
      if (documentIds.length > 0) {
        const validDocuments = await prisma.document.findMany({
          where: {
            id: { in: documentIds },
            organizationId: orgId,
            bucketName: env.SUPABASE_PRODUCT_BUCKET,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (validDocuments.length !== documentIds.length) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'One or more product images are invalid.');
        }
      }

      const created = await prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            organizationId: orgId,
            sku,
            name: body.name.trim(),
            productType: body.productType,
            hasVariants: body.productType === ProductType.VARIABLE,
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
            imageDocumentId: body.imageDocumentId || null,
            status: RecordStatus.ACTIVE,
          },
        });

        if (body.productType === ProductType.VARIABLE) {
          for (const attr of body.attributes) {
            await tx.productAttribute.create({
              data: {
                productId: product.id,
                name: attr.name.trim(),
                values: {
                  create: attr.values.map((val) => ({ value: val.trim() })),
                },
              },
            });
          }

          for (const v of body.variants) {
            await tx.productVariant.create({
              data: {
                organizationId: orgId,
                productId: product.id,
                sku: v.sku.trim().toUpperCase(),
                variantName: v.variantName.trim(),
                attributeValuesJson: v.attributeValues,
                purchasePricePaise: v.purchasePricePaise,
                sellingPricePaise: v.sellingPricePaise,
                reorderLevel: v.reorderLevel,
                barcode: v.barcode || null,
                imageDocumentId: v.imageDocumentId || null,
                status: RecordStatus.ACTIVE,
              },
            });
          }
        }

        return tx.product.findUnique({
          where: { id: product.id },
          include: { attributes: { include: { values: true } }, variants: true },
        });
      });

      return sendSuccess(res, created, 'Product created successfully.', 201);
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.post(
  '/products/:id/variants',
  requireRoles(UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const schema = z.object({
        sku: z.string().min(2),
        variantName: z.string().min(1),
        attributeValues: z.record(z.string(), z.string()),
        purchasePricePaise: z.number().int().nonnegative(),
        sellingPricePaise: z.number().int().nonnegative(),
        reorderLevel: z.number().nonnegative().default(0),
        barcode: z.string().optional().nullable(),
        imageDocumentId: z.string().uuid().optional().nullable(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const product = await prisma.product.findFirst({
        where: { id: String(req.params.id), organizationId: orgId },
      });
      if (!product) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product not found.');
      if (product.productType !== ProductType.VARIABLE || !product.hasVariants) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Variants can only be added to variable products.');
      }

      const vSku = body.sku.trim().toUpperCase();
      const dup = await prisma.productVariant.findUnique({
        where: { organizationId_sku: { organizationId: orgId, sku: vSku } },
      });
      if (dup) throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Variant SKU already exists.');
      const baseProductSku = await prisma.product.findFirst({
        where: { organizationId: orgId, sku: vSku },
        select: { id: true },
      });
      if (baseProductSku) throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Variant SKU already exists.');
      if (body.imageDocumentId) {
        const image = await prisma.document.findFirst({
          where: {
            id: body.imageDocumentId,
            organizationId: orgId,
            bucketName: env.SUPABASE_PRODUCT_BUCKET,
            deletedAt: null,
          },
        });
        if (!image) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Product image is invalid.');
      }
      const existingVariants = await prisma.productVariant.findMany({
        where: { organizationId: orgId, productId: product.id },
        select: { attributeValuesJson: true },
      });
      const combination = JSON.stringify(Object.entries(body.attributeValues).sort(([a], [b]) => a.localeCompare(b)));
      if (existingVariants.some((variant) =>
        JSON.stringify(Object.entries(variant.attributeValuesJson as Record<string, string>).sort(([a], [b]) => a.localeCompare(b))) === combination
      )) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'This variant attribute combination already exists.');
      }
      const created = await prisma.productVariant.create({
        data: {
          organizationId: orgId,
          productId: product.id,
          sku: vSku,
          variantName: body.variantName.trim(),
          attributeValuesJson: body.attributeValues,
          purchasePricePaise: body.purchasePricePaise,
          sellingPricePaise: body.sellingPricePaise,
          reorderLevel: body.reorderLevel,
          barcode: body.barcode || null,
          imageDocumentId: body.imageDocumentId || null,
          status: RecordStatus.ACTIVE,
        },
      });
      return sendSuccess(res, created, 'Product variant added.', 201);
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.patch(
  '/products/:id/variants/:variantId',
  requireRoles(UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const schema = z.object({
        sku: z.string().min(2).optional(),
        variantName: z.string().min(1).optional(),
        attributeValues: z.record(z.string(), z.string()).optional(),
        purchasePricePaise: z.number().int().nonnegative().optional(),
        sellingPricePaise: z.number().int().nonnegative().optional(),
        reorderLevel: z.number().nonnegative().optional(),
        barcode: z.string().optional().nullable(),
        imageDocumentId: z.string().uuid().optional().nullable(),
        status: z.nativeEnum(RecordStatus).optional(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const variant = await prisma.productVariant.findFirst({
        where: { id: String(req.params.variantId), productId: String(req.params.id), organizationId: orgId },
      });
      if (!variant) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product variant not found.');

      const identityChanged = (body.sku && body.sku.trim().toUpperCase() !== variant.sku) ||
        (body.variantName && body.variantName.trim() !== variant.variantName) ||
        (body.attributeValues && JSON.stringify(body.attributeValues) !== JSON.stringify(variant.attributeValuesJson));
      if (identityChanged) {
        const [
          balances,
          movements,
          requisitionLines,
          purchaseOrderLines,
          salesOrderLines,
          receiptLines,
          quotationLines,
          salesInvoiceLines,
          purchaseReturnLines,
          salesReturnLines,
        ] = await Promise.all([
          prisma.inventoryBalance.count({ where: { organizationId: orgId, variantId: variant.id } }),
          prisma.stockMovement.count({ where: { organizationId: orgId, variantId: variant.id } }),
          prisma.purchaseRequisitionLine.count({ where: { variantId: variant.id } }),
          prisma.purchaseOrderLine.count({ where: { variantId: variant.id } }),
          prisma.salesOrderLine.count({ where: { variantId: variant.id } }),
          prisma.goodsReceiptLine.count({ where: { variantId: variant.id } }),
          prisma.quotationLine.count({ where: { variantId: variant.id } }),
          prisma.salesInvoiceLine.count({ where: { variantId: variant.id } }),
          prisma.purchaseReturnLine.count({ where: { variantId: variant.id } }),
          prisma.salesReturnLine.count({ where: { variantId: variant.id } }),
        ]);
        if (
          balances + movements + requisitionLines + purchaseOrderLines + salesOrderLines +
          receiptLines + quotationLines + salesInvoiceLines + purchaseReturnLines + salesReturnLines > 0
        ) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Variant SKU and attributes cannot change after inventory or transaction history exists.');
        }
      }

      const sku = body.sku?.trim().toUpperCase();
      if (sku && sku !== variant.sku) {
        const [duplicateVariant, duplicateProduct] = await Promise.all([
          prisma.productVariant.findFirst({ where: { organizationId: orgId, sku, id: { not: variant.id } } }),
          prisma.product.findFirst({ where: { organizationId: orgId, sku } }),
        ]);
        if (duplicateVariant || duplicateProduct) {
          throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Variant SKU already exists.');
        }
      }
      if (body.imageDocumentId) {
        const image = await prisma.document.findFirst({
          where: {
            id: body.imageDocumentId,
            organizationId: orgId,
            bucketName: env.SUPABASE_PRODUCT_BUCKET,
            deletedAt: null,
          },
        });
        if (!image) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Product image is invalid.');
      }
      await prisma.productVariant.update({
        where: { id: variant.id },
        data: {
          ...(sku !== undefined ? { sku } : {}),
          ...(body.variantName !== undefined ? { variantName: body.variantName.trim() } : {}),
          ...(body.attributeValues !== undefined ? { attributeValuesJson: body.attributeValues } : {}),
          ...(body.purchasePricePaise !== undefined ? { purchasePricePaise: body.purchasePricePaise } : {}),
          ...(body.sellingPricePaise !== undefined ? { sellingPricePaise: body.sellingPricePaise } : {}),
          ...(body.reorderLevel !== undefined ? { reorderLevel: body.reorderLevel } : {}),
          ...(body.barcode !== undefined ? { barcode: body.barcode } : {}),
          ...(body.imageDocumentId !== undefined ? { imageDocumentId: body.imageDocumentId } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        },
      });
      return sendSuccess(res, { id: String(req.params.variantId) }, 'Product variant updated.');
    } catch (err) {
      next(err);
    }
  }
);

masterRouter.delete(
  '/products/:id/variants/:variantId',
  requireRoles(UserRole.ERP_ADMIN),
  async (req, res, next) => {
    try {
      const orgId = req.auth!.organizationId;
      const variantId = String(req.params.variantId);
      const [balCount, movCount, prCount, poCount, soCount, receiptCount, quoteCount, invoiceCount, purchaseReturnCount, salesReturnCount, reservationCount] = await Promise.all([
        prisma.inventoryBalance.count({ where: { organizationId: orgId, variantId } }),
        prisma.stockMovement.count({ where: { organizationId: orgId, variantId } }),
        prisma.purchaseRequisitionLine.count({ where: { variantId } }),
        prisma.purchaseOrderLine.count({ where: { variantId } }),
        prisma.salesOrderLine.count({ where: { variantId } }),
        prisma.goodsReceiptLine.count({ where: { variantId } }),
        prisma.quotationLine.count({ where: { variantId } }),
        prisma.salesInvoiceLine.count({ where: { variantId } }),
        prisma.purchaseReturnLine.count({ where: { variantId } }),
        prisma.salesReturnLine.count({ where: { variantId } }),
        prisma.stockReservation.count({ where: { organizationId: orgId, variantId } }),
      ]);
      if (balCount + movCount + prCount + poCount + soCount + receiptCount + quoteCount + invoiceCount + purchaseReturnCount + salesReturnCount + reservationCount > 0) {
        throw new AppError(
          409,
          ERROR_CODES.CONFLICT,
          'Cannot delete variant with existing stock or transaction history. Deactivate it instead.'
        );
      }
      const deleted = await prisma.productVariant.deleteMany({
        where: { id: variantId, productId: String(req.params.id), organizationId: orgId },
      });
      if (deleted.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product variant not found.');
      return sendSuccess(res, null, 'Product variant deleted.');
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
        sku: z.string().min(2).optional(),
        description: z.string().optional().nullable(),
        hsnCode: z.string().optional().nullable(),
        categoryId: z.string().uuid().optional(),
        unitId: z.string().uuid().optional(),
        taxRateId: z.string().uuid().optional(),
        purchasePricePaise: z.number().int().nonnegative().optional(),
        sellingPricePaise: z.number().int().nonnegative().optional(),
        trackInventory: z.boolean().optional(),
        reorderLevel: z.number().nonnegative().optional(),
        preferredVendorId: z.string().uuid().optional().nullable(),
        imageDocumentId: z.string().uuid().optional().nullable(),
        status: z.nativeEnum(RecordStatus).optional(),
        attributes: z.array(z.object({
          name: z.string().min(1),
          values: z.array(z.string().min(1)).min(1),
        })).optional(),
        variants: z.array(z.object({
          id: z.string().uuid().optional(),
          sku: z.string().min(2),
          variantName: z.string().min(1),
          attributeValues: z.record(z.string(), z.string()),
          purchasePricePaise: z.number().int().nonnegative(),
          sellingPricePaise: z.number().int().nonnegative(),
          reorderLevel: z.number().nonnegative(),
          barcode: z.string().optional().nullable(),
          imageDocumentId: z.string().uuid().optional().nullable(),
          status: z.nativeEnum(RecordStatus),
        })).optional(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const product = await prisma.product.findFirst({
        where: { id: String(req.params.id), organizationId: orgId },
      });
      if (!product) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product not found.');

      const sku = body.sku?.trim().toUpperCase();
      if (sku && sku !== product.sku) {
        const duplicateProduct = await prisma.product.findFirst({
          where: { organizationId: orgId, sku, id: { not: product.id } },
          select: { id: true },
        });
        const duplicateVariant = await prisma.productVariant.findFirst({
          where: { organizationId: orgId, sku },
          select: { id: true },
        });
        if (duplicateProduct || duplicateVariant) {
          throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Product SKU already exists.');
        }
      }

      if ((body.sku && body.sku.trim().toUpperCase() !== product.sku) ||
        (body.unitId && body.unitId !== product.unitId)) {
        const [references, purchaseReturnLines, salesReturnLines] = await Promise.all([
          prisma.product.findFirst({
            where: { id: product.id, organizationId: orgId },
            select: {
              _count: {
                select: {
                  inventoryBalances: true,
                  stockMovements: true,
                  stockReservations: true,
                  inventoryAlerts: true,
                  requisitionLines: true,
                  purchaseOrderLines: true,
                  goodsReceiptLines: true,
                  quotationLines: true,
                  salesOrderLines: true,
                  vendorInvoiceLines: true,
                  salesInvoiceLines: true,
                },
              },
            },
          }),
          prisma.purchaseReturnLine.count({ where: { productId: product.id } }),
          prisma.salesReturnLine.count({ where: { productId: product.id } }),
        ]);
        if (
          (references && Object.values(references._count).some((count) => count > 0)) ||
          purchaseReturnLines + salesReturnLines > 0
        ) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'SKU and unit cannot change after inventory or transaction history exists.');
        }
      }

      const [category, unit, taxRate, preferredVendor, image] = await Promise.all([
        body.categoryId ? prisma.productCategory.findFirst({ where: { id: body.categoryId, organizationId: orgId } }) : null,
        body.unitId ? prisma.unitOfMeasure.findFirst({ where: { id: body.unitId, organizationId: orgId } }) : null,
        body.taxRateId ? prisma.taxRate.findFirst({ where: { id: body.taxRateId, organizationId: orgId } }) : null,
        body.preferredVendorId ? prisma.vendor.findFirst({ where: { id: body.preferredVendorId, organizationId: orgId } }) : null,
        body.imageDocumentId ? prisma.document.findFirst({
          where: { id: body.imageDocumentId, organizationId: orgId, bucketName: env.SUPABASE_PRODUCT_BUCKET, deletedAt: null },
        }) : null,
      ]);
      if (body.categoryId && !category) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Category is invalid.');
      if (body.unitId && !unit) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Unit is invalid.');
      if (body.taxRateId && !taxRate) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Tax rate is invalid.');
      if (body.preferredVendorId && !preferredVendor) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Preferred vendor is invalid.');
      if (body.imageDocumentId && !image) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Product image is invalid.');

      if (body.variants && product.productType !== ProductType.VARIABLE) {
        throw new AppError(409, ERROR_CODES.CONFLICT, 'Simple products cannot be edited to add variants.');
      }

      const currentVariants = body.variants
        ? await prisma.productVariant.findMany({ where: { organizationId: orgId, productId: product.id } })
        : [];
      if (body.variants) {
        const submittedIds = body.variants.flatMap((variant) => variant.id ? [variant.id] : []);
        if (currentVariants.length !== submittedIds.length || currentVariants.some((variant) => !submittedIds.includes(variant.id))) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Existing variants cannot be omitted or deleted from a product update.');
        }
        const submittedSkus = body.variants.map((variant) => variant.sku.trim().toUpperCase());
        if (new Set(submittedSkus).size !== submittedSkus.length || submittedSkus.includes(product.sku)) {
          throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Product and variant SKUs must be unique.');
        }
        const nameSet = new Set((body.attributes ?? []).map((attribute) => attribute.name.trim().toLowerCase()));
        if (body.attributes && (nameSet.size !== body.attributes.length ||
          body.attributes.some((attribute) => new Set(attribute.values.map((value) => value.trim().toLowerCase())).size !== attribute.values.length))) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Product attributes and values must be unique.');
        }
        const [productSkuConflict, variantConflicts] = await Promise.all([
          prisma.product.findFirst({
            where: { organizationId: orgId, sku: { in: submittedSkus } },
            select: { sku: true },
          }),
          prisma.productVariant.findMany({
            where: { organizationId: orgId, sku: { in: submittedSkus }, productId: { not: product.id } },
            select: { sku: true },
          }),
        ]);
        if (productSkuConflict || variantConflicts.length > 0) {
          throw new AppError(409, ERROR_CODES.DUPLICATE_SKU, 'Product or variant SKU already exists.');
        }
        const combinations = body.variants.map((variant) => normalizeAttributeValues(variant.attributeValues));
        if (new Set(combinations).size !== combinations.length) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Duplicate variant attribute combinations are not permitted.');
        }
      }

      const nextAttributes = body.attributes?.map((attribute) => ({
        name: attribute.name.trim(),
        values: Array.from(new Set(attribute.values.map((value) => value.trim()))),
      }));
      const existingAttributes = body.variants && !nextAttributes
        ? await prisma.productAttribute.findMany({
            where: { productId: product.id },
            include: { values: true },
          })
        : [];
      const targetAttributes = nextAttributes ?? (body.variants
        ? existingAttributes.map((attribute) => ({
            name: attribute.name,
            values: attribute.values.map((value) => value.value),
          }))
        : null);
      if (targetAttributes) {
        const variantsToValidate = body.variants ?? await prisma.productVariant.findMany({
          where: { organizationId: orgId, productId: product.id },
          select: { attributeValuesJson: true },
        });
        for (const variant of variantsToValidate) {
          const values = 'attributeValues' in variant
            ? variant.attributeValues
            : variant.attributeValuesJson as Record<string, string>;
          if (Object.keys(values).length !== targetAttributes.length ||
            Object.entries(values).some(([name, value]) =>
              !targetAttributes.some((attribute) => attribute.name === name && attribute.values.includes(value))
            )) {
            throw new AppError(409, ERROR_CODES.CONFLICT, 'Existing variant attributes cannot be removed or renamed while in use.');
          }
        }
      }

      if (body.variants) {
        for (const variant of body.variants) {
          const current = variant.id ? currentVariants.find((item) => item.id === variant.id) : undefined;
          if (variant.id && !current) {
            throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Product variant not found for this product.');
          }
          if (current && (
            variant.sku.trim().toUpperCase() !== current.sku ||
            normalizeAttributeValues(variant.attributeValues) !== normalizeAttributeValues(current.attributeValuesJson as Record<string, string>)
          )) {
            const references = await prisma.productVariant.findFirst({
              where: { id: current.id, organizationId: orgId },
              select: {
                _count: {
                  select: {
                    inventoryBalances: true,
                    stockMovements: true,
                    stockReservations: true,
                    requisitionLines: true,
                    purchaseOrderLines: true,
                    goodsReceiptLines: true,
                    quotationLines: true,
                    salesOrderLines: true,
                    vendorInvoiceLines: true,
                    salesInvoiceLines: true,
                  },
                },
              },
            });
            if (references && Object.values(references._count).some((count) => count > 0)) {
              throw new AppError(409, ERROR_CODES.CONFLICT, 'Variant SKU and attributes cannot change after inventory or transaction history exists.');
            }
          }
          if (variant.imageDocumentId) {
            const variantImage = await prisma.document.findFirst({
              where: { id: variant.imageDocumentId, organizationId: orgId, bucketName: env.SUPABASE_PRODUCT_BUCKET, deletedAt: null },
              select: { id: true },
            });
            if (!variantImage) throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Variant image is invalid.');
          }
        }
      }

      await prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id: product.id },
          data: {
            ...(body.name !== undefined ? { name: body.name.trim() } : {}),
            ...(sku !== undefined ? { sku } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.hsnCode !== undefined ? { hsnCode: body.hsnCode } : {}),
            ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
            ...(body.unitId !== undefined ? { unitId: body.unitId } : {}),
            ...(body.taxRateId !== undefined ? { taxRateId: body.taxRateId } : {}),
            ...(body.purchasePricePaise !== undefined ? { purchasePricePaise: body.purchasePricePaise } : {}),
            ...(body.sellingPricePaise !== undefined ? { sellingPricePaise: body.sellingPricePaise } : {}),
            ...(body.trackInventory !== undefined ? { trackInventory: body.trackInventory } : {}),
            ...(body.reorderLevel !== undefined ? { reorderLevel: body.reorderLevel } : {}),
            ...(body.preferredVendorId !== undefined ? { preferredVendorId: body.preferredVendorId } : {}),
            ...(body.imageDocumentId !== undefined ? { imageDocumentId: body.imageDocumentId } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
          },
        });
        if (nextAttributes) {
          await tx.productAttribute.deleteMany({ where: { productId: product.id } });
          for (const attribute of nextAttributes) {
            await tx.productAttribute.create({
              data: {
                productId: product.id,
                name: attribute.name,
                values: { create: attribute.values.map((value) => ({ value })) },
              },
            });
          }
        }
        if (body.variants) {
          for (const variant of body.variants) {
            const data = {
              sku: variant.sku.trim().toUpperCase(),
              variantName: variant.variantName.trim(),
              attributeValuesJson: variant.attributeValues,
              purchasePricePaise: variant.purchasePricePaise,
              sellingPricePaise: variant.sellingPricePaise,
              reorderLevel: variant.reorderLevel,
              barcode: variant.barcode ?? null,
              imageDocumentId: variant.imageDocumentId ?? null,
              status: variant.status,
            };
            if (variant.id) {
              await tx.productVariant.update({ where: { id: variant.id }, data });
            } else {
              await tx.productVariant.create({
                data: { ...data, organizationId: orgId, productId: product.id },
              });
            }
          }
        }
      });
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
    const [prLines, poLines, soLines, movements, receipts, quotations, salesInvoices, vendorInvoices, purchaseReturns, salesReturns] = await Promise.all([
      prisma.purchaseRequisitionLine.count({ where: { productId: String(req.params.id) } }),
      prisma.purchaseOrderLine.count({ where: { productId: String(req.params.id) } }),
      prisma.salesOrderLine.count({ where: { productId: String(req.params.id) } }),
      prisma.stockMovement.count({ where: { productId: String(req.params.id) } }),
      prisma.goodsReceiptLine.count({ where: { productId: String(req.params.id) } }),
      prisma.quotationLine.count({ where: { productId: String(req.params.id) } }),
      prisma.salesInvoiceLine.count({ where: { productId: String(req.params.id) } }),
      prisma.vendorInvoiceLine.count({ where: { productId: String(req.params.id) } }),
      prisma.purchaseReturnLine.count({ where: { productId: String(req.params.id) } }),
      prisma.salesReturnLine.count({ where: { productId: String(req.params.id) } }),
    ]);
    if (prLines + poLines + soLines + movements + receipts + quotations + salesInvoices + vendorInvoices + purchaseReturns + salesReturns > 0) {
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
