import { Router } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import {
  AccountType,
  ApprovalTransactionType,
  CreditNoteType,
  FinancialPeriodStatus,
  JournalStatus,
  MatchingStatus,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  RecordStatus,
  SalesInvoiceStatus,
  UserRole,
  VendorInvoiceStatus,
} from '@prisma/client';
import { calculateLineAmounts, DOC_PREFIXES, ERROR_CODES, formatINR } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { authenticate, requireRoles } from '../../middleware/auth';
import { AppError, sendPaginated, sendSuccess } from '../../utils/errors';
import { nextDocumentNumber } from '../../utils/sequence';
import { createOutboxEvent, recordAuditEvent } from '../../utils/audit';
import { createApprovalRequestForTransaction } from '../approvals/approval.service';
import { generateErpPdfBuffer } from '../../utils/pdf';
import { generateOpaqueToken } from '../../utils/crypto';
import {
  createRazorpayTestOrder,
  getRazorpayTestKeyId,
} from '../../integrations/razorpay';
import { sendTransactionalEmail } from '../../integrations/brevo';
import { callPythonService } from '../../integrations/pythonClient';

export const financeRouter = Router();
financeRouter.use(authenticate);

// ============================================================================
// CHART OF ACCOUNTS
// ============================================================================
financeRouter.get('/accounts', async (req, res, next) => {
  try {
    const accounts = await prisma.account.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { code: 'asc' },
    });
    return sendSuccess(res, accounts);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/accounts',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        code: z.string().min(3),
        name: z.string().min(2),
        accountType: z.nativeEnum(AccountType),
        subtype: z.string().optional(),
        description: z.string().optional(),
        allowManualPosting: z.boolean().default(true),
      });
      const body = schema.parse(req.body);
      const normalBalance =
        body.accountType === AccountType.ASSET || body.accountType === AccountType.EXPENSE
          ? 'DEBIT'
          : 'CREDIT';
      const created = await prisma.account.create({
        data: {
          organizationId: req.auth!.organizationId,
          code: body.code.trim(),
          name: body.name.trim(),
          accountType: body.accountType,
          subtype: body.subtype || null,
          normalBalance,
          description: body.description || null,
          allowManualPosting: body.allowManualPosting,
        },
      });
      return sendSuccess(res, created, 'Account created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.patch(
  '/accounts/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2).optional(),
        description: z.string().optional().nullable(),
        allowManualPosting: z.boolean().optional(),
        status: z.nativeEnum(RecordStatus).optional(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const existing = await prisma.account.findFirst({
        where: { id: String(req.params.id), organizationId: orgId },
      });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Account not found.');
      if (existing.isControlAccount && body.allowManualPosting === true) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Protected control accounts cannot allow manual posting.');
      }
      const updated = await prisma.account.update({
        where: { id: existing.id },
        data: body,
      });
      return sendSuccess(res, updated, 'Account updated.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.delete(
  '/accounts/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const orgId = req.auth!.organizationId;
      const existing = await prisma.account.findFirst({
        where: { id: String(req.params.id), organizationId: orgId },
      });
      if (!existing) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Account not found.');
      if (existing.isControlAccount) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Protected system control accounts cannot be deleted.');
      }
      const lineCount = await prisma.journalLine.count({ where: { accountId: existing.id } });
      if (lineCount > 0) {
        throw new AppError(409, ERROR_CODES.RECORD_IN_USE, 'Account has posted or draft journal lines and cannot be deleted.');
      }
      await prisma.account.delete({ where: { id: existing.id } });
      return sendSuccess(res, null, 'Account deleted.');
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// JOURNAL ENTRIES & GENERAL LEDGER
// ============================================================================
financeRouter.get('/journals', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const where = { organizationId: req.auth!.organizationId };
    const [items, total] = await Promise.all([
      prisma.journalEntry.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          lines: { include: { account: { select: { code: true, name: true } } } },
          financialPeriod: { select: { name: true, status: true } },
        },
      }),
      prisma.journalEntry.count({ where }),
    ]);
    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/journals',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        journalDate: z.string(),
        branchId: z.string().uuid().optional().nullable(),
        departmentId: z.string().uuid().optional().nullable(),
        referenceNumber: z.string().max(80).optional().nullable(),
        description: z.string().min(2),
        submitForApproval: z.boolean().optional().default(true),
        lines: z
          .array(
            z.object({
              accountId: z.string().uuid(),
              description: z.string().optional(),
              debitPaise: z.number().int().nonnegative().default(0),
              creditPaise: z.number().int().nonnegative().default(0),
            })
          )
          .min(2),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      let totalDebit = 0;
      let totalCredit = 0;
      for (const l of body.lines) {
        if ((l.debitPaise > 0 && l.creditPaise > 0) || (l.debitPaise === 0 && l.creditPaise === 0)) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Each journal line must have either a positive debit or credit, not both.');
        }
        totalDebit += l.debitPaise;
        totalCredit += l.creditPaise;
      }

      if (totalDebit !== totalCredit) {
        throw new AppError(422, ERROR_CODES.UNBALANCED_JOURNAL, 'Debit and credit totals must be equal.');
      }

      const accountIds = Array.from(new Set(body.lines.map((l) => l.accountId)));
      const accounts = await prisma.account.findMany({
        where: { id: { in: accountIds }, organizationId: orgId, status: RecordStatus.ACTIVE },
      });
      if (accounts.length !== accountIds.length) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'All journal accounts must be active and belong to your organization.');
      }
      const blockedAccount = accounts.find((a) => a.isControlAccount || !a.allowManualPosting);
      if (blockedAccount) {
        throw new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          `Manual posting is not permitted on control/restricted account ${blockedAccount.code} (${blockedAccount.name}).`
        );
      }

      const jDate = new Date(body.journalDate);
      const fullDescription = body.referenceNumber?.trim()
        ? `[${body.referenceNumber.trim()}] ${body.description.trim()}`
        : body.description.trim();

      const created = await prisma.$transaction(async (tx) => {
        const period = await tx.financialPeriod.findFirst({
          where: {
            organizationId: orgId,
            status: FinancialPeriodStatus.OPEN,
            startDate: { lte: jDate },
            endDate: { gte: jDate },
          },
        });
        if (!period) {
          throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'Financial period is closed or unavailable for this date.');
        }

        const journalNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.JOURNAL_ENTRY);
        const j = await tx.journalEntry.create({
          data: {
            organizationId: orgId,
            journalNumber,
            journalDate: jDate,
            financialPeriodId: period.id,
            branchId: body.branchId || null,
            departmentId: body.departmentId || null,
            referenceType: 'MANUAL_JOURNAL',
            description: fullDescription,
            totalDebitPaise: totalDebit,
            totalCreditPaise: totalCredit,
            status: body.submitForApproval ? JournalStatus.PENDING_APPROVAL : JournalStatus.DRAFT,
            isSystemGenerated: false,
            createdByUserId: req.auth!.userId,
            lines: { create: body.lines },
          },
          include: { lines: { include: { account: { select: { code: true, name: true } } } } },
        });

        if (body.submitForApproval) {
          await createApprovalRequestForTransaction(tx, {
            organizationId: orgId,
            transactionType: ApprovalTransactionType.MANUAL_JOURNAL,
            entityId: j.id,
            entityReference: j.journalNumber,
            requestedByUserId: req.auth!.userId,
            branchId: j.branchId,
            departmentId: j.departmentId,
            amountPaise: totalDebit,
            requestId: res.locals.requestId as string,
          });
        }

        return j;
      });

      return sendSuccess(res, created, 'Journal entry created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/journals/:id/submit',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const orgId = req.auth!.organizationId;
      const updated = await prisma.$transaction(async (tx) => {
        const j = await tx.journalEntry.findFirst({
          where: { id: String(req.params.id), organizationId: orgId },
        });
        if (!j) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Journal entry not found.');
        if (j.status !== JournalStatus.DRAFT && j.status !== JournalStatus.REJECTED) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft or rejected journals can be submitted for approval.');
        }
        const nextJ = await tx.journalEntry.update({
          where: { id: j.id },
          data: { status: JournalStatus.PENDING_APPROVAL },
        });
        await createApprovalRequestForTransaction(tx, {
          organizationId: orgId,
          transactionType: ApprovalTransactionType.MANUAL_JOURNAL,
          entityId: j.id,
          entityReference: j.journalNumber,
          requestedByUserId: req.auth!.userId,
          branchId: j.branchId,
          departmentId: j.departmentId,
          amountPaise: j.totalDebitPaise,
          requestId: res.locals.requestId as string,
        });
        return nextJ;
      });
      return sendSuccess(res, updated, 'Journal submitted for approval.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.delete(
  '/journals/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const j = await prisma.journalEntry.findFirst({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      });
      if (!j) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Journal entry not found.');
      if (j.status !== JournalStatus.DRAFT) {
        throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only draft journals can be deleted. Posted journals must be reversed.');
      }
      await prisma.journalEntry.delete({ where: { id: j.id } });
      return sendSuccess(res, null, 'Draft journal deleted.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/journals/:id/post',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const posted = await prisma.$transaction(async (tx) => {
        const j = await tx.journalEntry.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { financialPeriod: true },
        });
        if (!j) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Journal entry not found.');
        if (j.status === JournalStatus.POSTED) {
          throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'Journal entry is already posted.');
        }
        if (j.status !== JournalStatus.APPROVED) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Manual journal must be approved before posting.');
        }
        if (j.financialPeriod.status !== FinancialPeriodStatus.OPEN) {
          throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'Financial period is closed.');
        }

        return tx.journalEntry.update({
          where: { id: j.id },
          data: { status: JournalStatus.POSTED, postedByUserId: req.auth!.userId, postedAt: new Date() },
        });
      });
      return sendSuccess(res, posted, 'Journal entry posted.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/journals/:id/reverse',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const reversed = await prisma.$transaction(async (tx) => {
        const orig = await tx.journalEntry.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { lines: true },
        });
        if (!orig) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Journal entry not found.');
        if (orig.status !== JournalStatus.POSTED) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Only posted journals can be reversed.');
        }
        if (orig.reversedByEntryId) {
          throw new AppError(409, ERROR_CODES.CONFLICT, 'Journal has already been reversed.');
        }

        const openPeriod = await tx.financialPeriod.findFirst({
          where: { organizationId: orig.organizationId, status: FinancialPeriodStatus.OPEN },
        });
        if (!openPeriod) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period.');

        const revNum = await nextDocumentNumber(tx, orig.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
        const revEntry = await tx.journalEntry.create({
          data: {
            organizationId: orig.organizationId,
            journalNumber: revNum,
            journalDate: new Date(),
            financialPeriodId: openPeriod.id,
            branchId: orig.branchId,
            departmentId: orig.departmentId,
            referenceType: 'REVERSAL',
            referenceId: orig.id,
            referenceNumber: orig.journalNumber,
            sourcePostingKey: `REV_${orig.id}`,
            description: `Reversal of ${orig.journalNumber}`,
            totalDebitPaise: orig.totalCreditPaise,
            totalCreditPaise: orig.totalDebitPaise,
            status: JournalStatus.POSTED,
            isSystemGenerated: true,
            createdByUserId: req.auth!.userId,
            postedByUserId: req.auth!.userId,
            postedAt: new Date(),
            lines: {
              create: orig.lines.map((l) => ({
                accountId: l.accountId,
                description: `Reversal: ${l.description ?? ''}`,
                debitPaise: l.creditPaise,
                creditPaise: l.debitPaise,
              })),
            },
          },
        });

        await tx.journalEntry.update({
          where: { id: orig.id },
          data: { status: JournalStatus.REVERSED, reversedByEntryId: revEntry.id },
        });

        return revEntry;
      });
      return sendSuccess(res, reversed, 'Journal entry reversed.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get('/ledger', async (req, res, next) => {
  try {
    const accountId = req.query.accountId ? String(req.query.accountId) : undefined;
    const lines = await prisma.journalLine.findMany({
      where: {
        journalEntry: {
          organizationId: req.auth!.organizationId,
          status: JournalStatus.POSTED,
        },
        ...(accountId ? { accountId } : {}),
      },
      include: {
        account: { select: { code: true, name: true, accountType: true } },
        journalEntry: {
          select: {
            id: true,
            journalNumber: true,
            journalDate: true,
            referenceType: true,
            referenceNumber: true,
            description: true,
          },
        },
      },
      orderBy: { journalEntry: { journalDate: 'asc' } },
      take: 200,
    });
    return sendSuccess(res, lines);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// VENDOR INVOICES & 3-WAY MATCHING
// ============================================================================
financeRouter.get('/vendor-invoices', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const where = { organizationId: req.auth!.organizationId };
    const [items, total] = await Promise.all([
      prisma.vendorInvoice.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          vendor: { select: { id: true, name: true, code: true } },
          purchaseOrder: { select: { id: true, poNumber: true } },
          lines: {
            include: {
              product: { select: { sku: true, name: true } },
              variant: { select: { sku: true, variantName: true } },
            },
          },
          matches: { orderBy: { checkedAt: 'desc' }, take: 1 },
        },
      }),
      prisma.vendorInvoice.count({ where }),
    ]);
    return sendPaginated(res, items, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/vendor-invoices',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        vendorId: z.string().uuid(),
        vendorInvoiceNumber: z.string().min(2),
        purchaseOrderId: z.string().uuid(),
        invoiceDate: z.string().optional(),
        dueDate: z.string(),
        notes: z.string().optional(),
        lines: z
          .array(
            z.object({
              productId: z.string().uuid(),
              goodsReceiptLineId: z.string().uuid(),
              quantity: z.number().positive(),
              unitPricePaise: z.number().int().nonnegative(),
              discountPaise: z.number().int().nonnegative().default(0),
              taxRatePercent: z.number().min(0).max(100),
            })
          )
          .min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const dup = await tx.vendorInvoice.findUnique({
          where: {
            organizationId_vendorId_vendorInvoiceNumber: {
              organizationId: orgId,
              vendorId: body.vendorId,
              vendorInvoiceNumber: body.vendorInvoiceNumber.trim(),
            },
          },
        });
        if (dup) {
          throw new AppError(409, ERROR_CODES.DUPLICATE_VENDOR_INVOICE, 'Vendor invoice number already exists for this vendor.');
        }

        const po = await tx.purchaseOrder.findFirst({
          where: { id: body.purchaseOrderId, organizationId: orgId },
          include: { vendor: true, warehouse: true },
        });
        if (!po) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Purchase order not found.');

        const isInterState = po.vendor.state.trim().toLowerCase() !== po.warehouse.state.trim().toLowerCase();
        let subtotalPaise = 0;
        let discountPaise = 0;
        let cgstPaise = 0;
        let sgstPaise = 0;
        let igstPaise = 0;
        let totalTaxPaise = 0;
        let grandTotalPaise = 0;

        const lineCreates = [];
        for (const l of body.lines) {
          const calc = calculateLineAmounts({
            quantity: l.quantity,
            unitPricePaise: l.unitPricePaise,
            discountType: 'FIXED',
            discountValue: l.discountPaise,
            taxRatePercent: l.taxRatePercent,
            isInterState,
          });
          subtotalPaise += calc.grossPaise;
          discountPaise += calc.discountPaise;
          cgstPaise += calc.cgstPaise;
          sgstPaise += calc.sgstPaise;
          igstPaise += calc.igstPaise;
          totalTaxPaise += calc.taxPaise;
          grandTotalPaise += calc.totalPaise;

          lineCreates.push({
            productId: l.productId,
            quantity: l.quantity,
            unitPricePaise: l.unitPricePaise,
            discountPaise: l.discountPaise,
            taxRatePercent: l.taxRatePercent,
            taxablePaise: calc.taxablePaise,
            cgstPaise: calc.cgstPaise,
            sgstPaise: calc.sgstPaise,
            igstPaise: calc.igstPaise,
            taxPaise: calc.taxPaise,
            lineTotalPaise: calc.totalPaise,
            allocations: {
              create: [{ goodsReceiptLineId: l.goodsReceiptLineId, allocatedQuantity: l.quantity }],
            },
          });
        }

        const invoiceNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.VENDOR_INVOICE);
        return tx.vendorInvoice.create({
          data: {
            organizationId: orgId,
            invoiceNumber,
            vendorInvoiceNumber: body.vendorInvoiceNumber.trim(),
            vendorId: po.vendorId,
            purchaseOrderId: po.id,
            invoiceDate: body.invoiceDate ? new Date(body.invoiceDate) : new Date(),
            dueDate: new Date(body.dueDate),
            branchId: po.branchId,
            billingAddress: po.vendorBillingAddress,
            paymentTerms: po.paymentTerms,
            notes: body.notes || null,
            subtotalPaise,
            discountPaise,
            cgstPaise,
            sgstPaise,
            igstPaise,
            totalTaxPaise,
            grandTotalPaise,
            outstandingPaise: grandTotalPaise,
            status: VendorInvoiceStatus.PENDING_MATCH,
            matchingStatus: MatchingStatus.PENDING,
            lines: { create: lineCreates },
          },
          include: { lines: { include: { allocations: true } } },
        });
      });

      return sendSuccess(res, created, 'Vendor invoice created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/vendor-invoices/:id/match',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const inv = await tx.vendorInvoice.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: {
            purchaseOrder: { include: { lines: true } },
            lines: { include: { allocations: { include: { goodsReceiptLine: true } }, product: true } },
          },
        });
        if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor invoice not found.');

        const discrepancies: Array<{ product: string; issue: string }> = [];
        let matchStatus: MatchingStatus = MatchingStatus.MATCHED;

        for (const line of inv.lines) {
          const poLine = inv.purchaseOrder.lines.find((pl) => pl.productId === line.productId);
          if (!poLine) {
            discrepancies.push({ product: line.product.name, issue: 'Product not in Purchase Order' });
            matchStatus = MatchingStatus.QUANTITY_MISMATCH;
            continue;
          }

          let totalAllocatedAvailable = 0;
          for (const alloc of line.allocations) {
            const grnLine = alloc.goodsReceiptLine;
            const uninvoiced = Number(grnLine.acceptedQuantity) - Number(grnLine.invoicedQuantity);
            totalAllocatedAvailable += uninvoiced;
          }

          if (Number(line.quantity) > totalAllocatedAvailable + 0.0001) {
            discrepancies.push({
              product: line.product.name,
              issue: `Invoice qty (${Number(line.quantity)}) exceeds uninvoiced received qty (${totalAllocatedAvailable})`,
            });
            matchStatus = MatchingStatus.QUANTITY_MISMATCH;
          }

          if (line.unitPricePaise !== poLine.unitPricePaise) {
            discrepancies.push({
              product: line.product.name,
              issue: `Invoice price (${formatINR(line.unitPricePaise)}) does not match PO price (${formatINR(poLine.unitPricePaise)})`,
            });
            if (matchStatus === MatchingStatus.MATCHED) {
              matchStatus = MatchingStatus.PRICE_MISMATCH;
            }
          }
        }

        const newStatus =
          matchStatus === MatchingStatus.MATCHED
            ? VendorInvoiceStatus.MATCHED
            : VendorInvoiceStatus.MATCH_EXCEPTION;

        await tx.invoiceMatch.create({
          data: {
            vendorInvoiceId: inv.id,
            status: matchStatus,
            detailsJson: { discrepancies },
            checkedByUserId: req.auth!.userId,
          },
        });

        return tx.vendorInvoice.update({
          where: { id: inv.id },
          data: { matchingStatus: matchStatus, status: newStatus },
          include: { matches: { orderBy: { checkedAt: 'desc' }, take: 1 } },
        });
      });

      return sendSuccess(res, result, `Three-way matching completed: ${result.matchingStatus}`);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/vendor-invoices/:id/post',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const posted = await prisma.$transaction(async (tx) => {
        const inv = await tx.vendorInvoice.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: {
            purchaseOrder: true,
            lines: { include: { allocations: { include: { goodsReceiptLine: true } } } },
          },
        });
        if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor invoice not found.');
        if (inv.status === VendorInvoiceStatus.POSTED || inv.status === VendorInvoiceStatus.PAID) {
          throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'Vendor invoice has already been posted.');
        }
        if (inv.matchingStatus !== MatchingStatus.MATCHED && inv.matchingStatus !== MatchingStatus.EXCEPTION_APPROVED) {
          throw new AppError(409, ERROR_CODES.PRICE_MISMATCH, 'Vendor invoice must pass three-way matching before posting.');
        }

        const period = await tx.financialPeriod.findFirst({
          where: {
            organizationId: inv.organizationId,
            status: FinancialPeriodStatus.OPEN,
            startDate: { lte: inv.invoiceDate },
            endDate: { gte: inv.invoiceDate },
          },
        });
        if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'Financial period is closed.');

        // Lock receipt allocations to prevent double-invoicing
        for (const line of inv.lines) {
          for (const alloc of line.allocations) {
            const grnLine = await tx.goodsReceiptLine.findUniqueOrThrow({
              where: { id: alloc.goodsReceiptLineId },
            });
            const remaining = Number(grnLine.acceptedQuantity) - Number(grnLine.invoicedQuantity);
            if (Number(alloc.allocatedQuantity) > remaining + 0.0001) {
              throw new AppError(409, ERROR_CODES.INVOICE_EXCEEDS_RECEIPT, 'Invoice quantity exceeds uninvoiced received quantity.');
            }
            await tx.goodsReceiptLine.update({
              where: { id: grnLine.id },
              data: { invoicedQuantity: Number(grnLine.invoicedQuantity) + Number(alloc.allocatedQuantity) },
            });
          }
        }

        // Journal: Debit GRNI (net taxable), Debit Input CGST/SGST/IGST, Credit Accounts Payable (grandTotal)
        const netGoodsPaise = inv.subtotalPaise - inv.discountPaise;
        const [grniAcc, cgstAcc, sgstAcc, igstAcc, apAcc] = await Promise.all([
          tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: inv.organizationId, code: '2100' } } }),
          tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: inv.organizationId, code: '1300' } } }),
          tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: inv.organizationId, code: '1310' } } }),
          tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: inv.organizationId, code: '1320' } } }),
          tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: inv.organizationId, code: '2000' } } }),
        ]);

        const jLines = [
          { accountId: grniAcc.id, description: `GRNI cleared - ${inv.invoiceNumber}`, debitPaise: netGoodsPaise, creditPaise: 0 },
          ...(inv.cgstPaise > 0 ? [{ accountId: cgstAcc.id, description: `Input CGST - ${inv.invoiceNumber}`, debitPaise: inv.cgstPaise, creditPaise: 0 }] : []),
          ...(inv.sgstPaise > 0 ? [{ accountId: sgstAcc.id, description: `Input SGST - ${inv.invoiceNumber}`, debitPaise: inv.sgstPaise, creditPaise: 0 }] : []),
          ...(inv.igstPaise > 0 ? [{ accountId: igstAcc.id, description: `Input IGST - ${inv.invoiceNumber}`, debitPaise: inv.igstPaise, creditPaise: 0 }] : []),
          { accountId: apAcc.id, description: `Accounts Payable - ${inv.vendorInvoiceNumber}`, debitPaise: 0, creditPaise: inv.grandTotalPaise },
        ];

        const jNum = await nextDocumentNumber(tx, inv.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
        await tx.journalEntry.create({
          data: {
            organizationId: inv.organizationId,
            journalNumber: jNum,
            journalDate: inv.invoiceDate,
            financialPeriodId: period.id,
            branchId: inv.branchId,
            referenceType: 'VENDOR_INVOICE',
            referenceId: inv.id,
            referenceNumber: inv.invoiceNumber,
            sourcePostingKey: `VIN_POST_${inv.id}`,
            description: `Vendor Invoice ${inv.invoiceNumber} (${inv.vendorInvoiceNumber})`,
            totalDebitPaise: inv.grandTotalPaise,
            totalCreditPaise: inv.grandTotalPaise,
            status: JournalStatus.POSTED,
            isSystemGenerated: true,
            createdByUserId: req.auth!.userId,
            postedByUserId: req.auth!.userId,
            postedAt: new Date(),
            lines: { create: jLines },
          },
        });

        // Move budget commitment to actual spending
        const commitment = await tx.budgetCommitment.findFirst({
          where: { purchaseOrderId: inv.purchaseOrderId, status: 'ACTIVE' },
        });
        if (commitment) {
          const consume = Math.min(inv.grandTotalPaise, commitment.committedPaise - commitment.consumedPaise);
          if (consume > 0) {
            await tx.budgetCommitment.update({
              where: { id: commitment.id },
              data: { consumedPaise: { increment: consume } },
            });
            await tx.departmentBudget.update({
              where: { id: commitment.departmentBudgetId },
              data: {
                committedPaise: { decrement: consume },
                actualPaise: { increment: consume },
              },
            });
          }
        }

        await recordAuditEvent(tx, {
          organizationId: inv.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'VENDOR_INVOICE_POSTED',
          module: 'FINANCE',
          entityType: 'VendorInvoice',
          entityId: inv.id,
          entityReference: inv.invoiceNumber,
          requestId: res.locals.requestId as string,
        });

        return tx.vendorInvoice.update({
          where: { id: inv.id },
          data: { status: VendorInvoiceStatus.POSTED, postedAt: new Date() },
        });
      });

      return sendSuccess(res, posted, 'Vendor invoice posted to ledger.');
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// SALES INVOICES
// ============================================================================
financeRouter.get('/sales-invoices', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 10));
    const where = { organizationId: req.auth!.organizationId };
    const [items, total] = await Promise.all([
      prisma.salesInvoice.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, name: true, code: true, email: true } },
          salesOrder: { select: { id: true, orderNumber: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
          paymentLinks: {
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: {
              id: true,
              token: true,
              amountPaise: true,
              customerEmail: true,
              status: true,
              expiresAt: true,
              paidAt: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.salesInvoice.count({ where }),
    ]);
    const paymentLinkIds = items.flatMap((invoice) => invoice.paymentLinks.map((link) => link.id));
    const emailLogs = paymentLinkIds.length
      ? await prisma.emailDeliveryLog.findMany({
          where: {
            organizationId: req.auth!.organizationId,
            relatedRecordId: { in: paymentLinkIds },
            eventType: 'PAYMENT_LINK',
          },
          orderBy: { createdAt: 'desc' },
          select: { relatedRecordId: true, status: true, createdAt: true },
        })
      : [];
    const latestEmailByLink = new Map<string, (typeof emailLogs)[number]>();
    for (const log of emailLogs) {
      if (log.relatedRecordId && !latestEmailByLink.has(log.relatedRecordId)) {
        latestEmailByLink.set(log.relatedRecordId, log);
      }
    }
    const now = new Date();
    const itemsWithDelivery = items.map((invoice) => ({
      ...invoice,
      paymentLinks: invoice.paymentLinks.map((link) => {
        const latestEmail = latestEmailByLink.get(link.id);
        return {
          ...link,
          customerEmail: invoice.customer.email,
          status:
            invoice.outstandingPaise <= 0
              ? 'PAID'
              : link.status === 'ACTIVE' && link.expiresAt <= now
                ? 'EXPIRED'
                : link.status === 'ACTIVE' && link.amountPaise > invoice.outstandingPaise
                  ? 'CANCELLED'
                  : link.status,
          latestEmailStatus: latestEmail?.status ?? null,
          latestEmailAt: latestEmail?.createdAt ?? null,
        };
      }),
    }));
    return sendPaginated(res, itemsWithDelivery, total, page, pageSize);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/sales-invoices',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        salesOrderId: z.string().uuid(),
        shipmentId: z.string().uuid().optional(),
        dueDate: z.string().optional(),
        notes: z.string().optional(),
        postImmediately: z.boolean().optional().default(true),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const created = await prisma.$transaction(async (tx) => {
        const so = await tx.salesOrder.findFirst({
          where: { id: body.salesOrderId, organizationId: orgId },
          include: {
            customer: true,
            lines: true,
            shipments: {
              where: {
                ...(body.shipmentId ? { id: body.shipmentId } : {}),
                status: { in: ['DISPATCHED', 'IN_TRANSIT', 'DELIVERED'] },
              },
              include: { lines: true },
            },
          },
        });
        if (!so) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales order not found.');
        if (so.shipments.length === 0) {
          throw new AppError(400, ERROR_CODES.INVALID_STATE_TRANSITION, 'No dispatched shipment found for this sales order.');
        }

        const lineCreates = [];
        let subtotalPaise = 0;
        let discountPaise = 0;
        let cgstPaise = 0;
        let sgstPaise = 0;
        let igstPaise = 0;
        let totalTaxPaise = 0;
        let grandTotalPaise = 0;

        const isInterState = so.igstPaise > 0;

        for (const shp of so.shipments) {
          for (const sl of shp.lines) {
            const uninvoiced = Number(sl.dispatchQuantity) - Number(sl.invoicedQuantity);
            if (uninvoiced <= 0) continue;

            const soLine = so.lines.find((l) => l.id === sl.salesOrderLineId);
            if (!soLine) continue;

            const calc = calculateLineAmounts({
              quantity: uninvoiced,
              unitPricePaise: soLine.unitPricePaise,
              discountType: soLine.discountType,
              discountValue: soLine.discountValue,
              taxRatePercent: Number(soLine.taxRatePercent),
              isInterState,
            });

            subtotalPaise += calc.grossPaise;
            discountPaise += calc.discountPaise;
            cgstPaise += calc.cgstPaise;
            sgstPaise += calc.sgstPaise;
            igstPaise += calc.igstPaise;
            totalTaxPaise += calc.taxPaise;
            grandTotalPaise += calc.totalPaise;

            await tx.shipmentLine.update({
              where: { id: sl.id },
              data: { invoicedQuantity: Number(sl.invoicedQuantity) + uninvoiced },
            });
            await tx.salesOrderLine.update({
              where: { id: soLine.id },
              data: { invoicedQuantity: { increment: uninvoiced } },
            });

            lineCreates.push({
              productId: sl.productId,
              variantId: soLine.variantId,
              quantity: uninvoiced,
              unitPricePaise: soLine.unitPricePaise,
              discountPaise: calc.discountPaise,
              taxRatePercent: Number(soLine.taxRatePercent),
              taxablePaise: calc.taxablePaise,
              cgstPaise: calc.cgstPaise,
              sgstPaise: calc.sgstPaise,
              igstPaise: calc.igstPaise,
              taxPaise: calc.taxPaise,
              lineTotalPaise: calc.totalPaise,
              allocations: {
                create: [{ shipmentLineId: sl.id, allocatedQuantity: uninvoiced }],
              },
            });
          }
        }

        if (lineCreates.length === 0) {
          throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'All dispatched quantities have already been invoiced.');
        }

        const invoiceNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.SALES_INVOICE);
        const invoiceDate = new Date();
        const dueDate = body.dueDate ? new Date(body.dueDate) : new Date(Date.now() + 30 * 86400000);

        const sin = await tx.salesInvoice.create({
          data: {
            organizationId: orgId,
            invoiceNumber,
            salesOrderId: so.id,
            customerId: so.customerId,
            invoiceDate,
            dueDate,
            branchId: so.branchId,
            billingAddressSnapshot: so.billingAddressSnapshot,
            shippingAddressSnapshot: so.shippingAddressSnapshot,
            paymentTerms: so.paymentTerms,
            notes: body.notes || null,
            subtotalPaise,
            discountPaise,
            cgstPaise,
            sgstPaise,
            igstPaise,
            totalTaxPaise,
            grandTotalPaise,
            outstandingPaise: grandTotalPaise,
            status: body.postImmediately ? SalesInvoiceStatus.POSTED : SalesInvoiceStatus.DRAFT,
            postedAt: body.postImmediately ? new Date() : null,
            lines: { create: lineCreates },
          },
          include: { lines: true },
        });

        if (body.postImmediately) {
          const period = await tx.financialPeriod.findFirst({
            where: { organizationId: orgId, status: FinancialPeriodStatus.OPEN },
          });
          if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'No open financial period.');

          const netRevenue = subtotalPaise - discountPaise;
          const [arAcc, revAcc, cgstAcc, sgstAcc, igstAcc] = await Promise.all([
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code: '1100' } } }),
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code: '4000' } } }),
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code: '2200' } } }),
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code: '2210' } } }),
            tx.account.findUniqueOrThrow({ where: { organizationId_code: { organizationId: orgId, code: '2220' } } }),
          ]);

          const jNum = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.JOURNAL_ENTRY);
          await tx.journalEntry.create({
            data: {
              organizationId: orgId,
              journalNumber: jNum,
              journalDate: invoiceDate,
              financialPeriodId: period.id,
              branchId: so.branchId,
              referenceType: 'SALES_INVOICE',
              referenceId: sin.id,
              referenceNumber: sin.invoiceNumber,
              sourcePostingKey: `SIN_POST_${sin.id}`,
              description: `Sales Invoice ${sin.invoiceNumber}`,
              totalDebitPaise: grandTotalPaise,
              totalCreditPaise: grandTotalPaise,
              status: JournalStatus.POSTED,
              isSystemGenerated: true,
              createdByUserId: req.auth!.userId,
              postedByUserId: req.auth!.userId,
              postedAt: new Date(),
              lines: {
                create: [
                  { accountId: arAcc.id, description: `AR - ${sin.invoiceNumber}`, debitPaise: grandTotalPaise, creditPaise: 0 },
                  { accountId: revAcc.id, description: `Sales Revenue - ${sin.invoiceNumber}`, debitPaise: 0, creditPaise: netRevenue },
                  ...(cgstPaise > 0 ? [{ accountId: cgstAcc.id, description: `Output CGST - ${sin.invoiceNumber}`, debitPaise: 0, creditPaise: cgstPaise }] : []),
                  ...(sgstPaise > 0 ? [{ accountId: sgstAcc.id, description: `Output SGST - ${sin.invoiceNumber}`, debitPaise: 0, creditPaise: sgstPaise }] : []),
                  ...(igstPaise > 0 ? [{ accountId: igstAcc.id, description: `Output IGST - ${sin.invoiceNumber}`, debitPaise: 0, creditPaise: igstPaise }] : []),
                ],
              },
            },
          });
        }

        return sin;
      });

      return sendSuccess(res, created, 'Sales invoice generated.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get('/sales-invoices/:id/pdf', async (req, res, next) => {
  try {
    const sin = await prisma.salesInvoice.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: {
        organization: true,
        customer: true,
        lines: { include: { product: true, variant: { select: { sku: true, variantName: true } } } },
      },
    });
    if (!sin) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales invoice not found.');
    const pdf = await generateErpPdfBuffer({
      organizationName: sin.organization.name,
      title: 'TAX INVOICE',
      documentNumber: sin.invoiceNumber,
      dateLabel: sin.invoiceDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Customer', value: `${sin.customer.name} (${sin.customer.code})` },
        { label: 'Due Date', value: sin.dueDate.toISOString().slice(0, 10) },
        { label: 'Status', value: sin.status },
      ],
      columns: [
        { header: 'SKU', width: 75 },
        { header: 'Product', width: 170 },
        { header: 'Qty', width: 55, align: 'right' },
        { header: 'Unit Price', width: 75, align: 'right' },
        { header: 'Tax', width: 65, align: 'right' },
        { header: 'Line Total', width: 75, align: 'right' },
      ],
      rows: sin.lines.map((l) => [
        l.variant?.sku ?? l.product.sku,
        l.variant ? `${l.product.name} (${l.variant.variantName})` : l.product.name,
        String(Number(l.quantity)),
        formatINR(l.unitPricePaise),
        formatINR(l.taxPaise),
        formatINR(l.lineTotalPaise),
      ]),
      totals: [
        { label: 'Grand Total', value: formatINR(sin.grandTotalPaise), bold: true },
        { label: 'Paid', value: formatINR(sin.paidPaise) },
        { label: 'Outstanding', value: formatINR(sin.outstandingPaise), bold: true },
      ],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${sin.invoiceNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// VENDOR & CUSTOMER PAYMENTS + RAZORPAY LINKS
// ============================================================================
financeRouter.get('/payments', async (req, res, next) => {
  try {
    const direction = req.query.direction ? String(req.query.direction) : undefined;
    const items = await prisma.payment.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        ...(direction ? { direction: direction as PaymentDirection } : {}),
      },
      include: {
        vendor: { select: { id: true, name: true, code: true } },
        customer: { select: { id: true, name: true, code: true } },
        allocations: {
          include: {
            vendorInvoice: { select: { invoiceNumber: true } },
            salesInvoice: { select: { invoiceNumber: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/payments/vendor',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        vendorId: z.string().uuid(),
        paymentDate: z.string().optional(),
        paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_TRANSFER),
        accountId: z.string().uuid(),
        amountPaise: z.number().int().positive(),
        referenceNumber: z.string().min(2),
        notes: z.string().optional(),
        submitForApproval: z.boolean().optional().default(true),
        allocations: z.array(z.object({ vendorInvoiceId: z.string().uuid(), allocatedPaise: z.number().int().positive() })).min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const totalAllocated = body.allocations.reduce((s, a) => s + a.allocatedPaise, 0);
      if (totalAllocated !== body.amountPaise) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Total allocated amount must equal payment amount.');
      }

      const created = await prisma.$transaction(async (tx) => {
        const invoiceIds = Array.from(new Set(body.allocations.map((allocation) => allocation.vendorInvoiceId)));
        const invoices = await tx.vendorInvoice.findMany({
          where: {
            id: { in: invoiceIds },
            organizationId: orgId,
            vendorId: body.vendorId,
            branch: { is: { organizationId: orgId } },
            purchaseOrder: { is: { organizationId: orgId, vendorId: body.vendorId } },
          },
          select: { id: true, branchId: true, outstandingPaise: true },
        });
        if (invoices.length !== invoiceIds.length) {
          throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor invoice not found.');
        }

        const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
        for (const alloc of body.allocations) {
          const inv = invoiceById.get(alloc.vendorInvoiceId);
          if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Vendor invoice not found.');
          if (alloc.allocatedPaise > inv.outstandingPaise) {
            throw new AppError(422, ERROR_CODES.PAYMENT_EXCEEDS_OUTSTANDING, 'Payment amount exceeds outstanding invoice balance.');
          }
        }

        let branchId: string | null = null;
        let departmentId: string | null = null;
        if (body.submitForApproval) {
          const transactionBranchIds = Array.from(new Set(invoices.map((invoice) => invoice.branchId)));
          if (transactionBranchIds.length !== 1) {
            throw new AppError(
              422,
              ERROR_CODES.VALIDATION_ERROR,
              'A vendor payment submitted for approval must allocate invoices from a single branch.'
            );
          }
          branchId = transactionBranchIds[0];
          if (
            req.auth!.role !== UserRole.ERP_ADMIN &&
            req.auth!.branchIds.length > 0 &&
            !req.auth!.branchIds.includes(branchId)
          ) {
            throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You do not have access to the vendor invoice branch.');
          }

          departmentId = req.auth!.primaryDepartmentId;
          if (departmentId) {
            if (
              req.auth!.role !== UserRole.ERP_ADMIN &&
              req.auth!.departmentIds.length > 0 &&
              !req.auth!.departmentIds.includes(departmentId)
            ) {
              throw new AppError(403, ERROR_CODES.FORBIDDEN, 'You do not have access to your primary department.');
            }
          }
        }

        const paymentNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.PAYMENT);
        const pay = await tx.payment.create({
          data: {
            organizationId: orgId,
            paymentNumber,
            direction: PaymentDirection.OUTBOUND_VENDOR,
            vendorId: body.vendorId,
            paymentDate: body.paymentDate ? new Date(body.paymentDate) : new Date(),
            paymentMethod: body.paymentMethod,
            accountId: body.accountId,
            amountPaise: body.amountPaise,
            referenceNumber: body.referenceNumber,
            notes: body.notes || null,
            status: body.submitForApproval ? PaymentStatus.PENDING_APPROVAL : PaymentStatus.DRAFT,
            createdByUserId: req.auth!.userId,
            allocations: { create: body.allocations },
          },
          include: { allocations: true },
        });

        if (body.submitForApproval) {
          await createApprovalRequestForTransaction(tx, {
            organizationId: orgId,
            transactionType: ApprovalTransactionType.VENDOR_PAYMENT,
            entityId: pay.id,
            entityReference: pay.paymentNumber,
            requestedByUserId: req.auth!.userId,
            branchId,
            departmentId,
            amountPaise: pay.amountPaise,
            requestId: res.locals.requestId as string,
          });
        }

        return pay;
      }, { timeout: 10000 });

      return sendSuccess(res, created, 'Vendor payment recorded.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/payments/:id/post',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const posted = await prisma.$transaction(async (tx) => {
        const pay = await tx.payment.findFirst({
          where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
          include: { allocations: true, vendor: true },
        });
        if (!pay) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment not found.');
        if (pay.status === PaymentStatus.POSTED) {
          throw new AppError(409, ERROR_CODES.ALREADY_POSTED, 'Payment has already been posted.');
        }
        if (pay.direction === PaymentDirection.OUTBOUND_VENDOR && pay.status !== PaymentStatus.APPROVED) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'Vendor payment must be approved before posting.');
        }

        const period = await tx.financialPeriod.findFirst({
          where: { organizationId: pay.organizationId, status: FinancialPeriodStatus.OPEN },
        });
        if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'Financial period is closed.');

        if (pay.direction === PaymentDirection.OUTBOUND_VENDOR) {
          for (const alloc of pay.allocations) {
            if (!alloc.vendorInvoiceId) continue;
            const inv = await tx.vendorInvoice.findUniqueOrThrow({ where: { id: alloc.vendorInvoiceId } });
            if (alloc.allocatedPaise > inv.outstandingPaise) {
              throw new AppError(422, ERROR_CODES.PAYMENT_EXCEEDS_OUTSTANDING, 'Allocation exceeds outstanding invoice balance.');
            }
            const newPaid = inv.paidPaise + alloc.allocatedPaise;
            const newOut = inv.outstandingPaise - alloc.allocatedPaise;
            await tx.vendorInvoice.update({
              where: { id: inv.id },
              data: {
                paidPaise: newPaid,
                outstandingPaise: newOut,
                status: newOut === 0 ? VendorInvoiceStatus.PAID : VendorInvoiceStatus.PARTIALLY_PAID,
              },
            });
          }

          const apAcc = await tx.account.findUniqueOrThrow({
            where: { organizationId_code: { organizationId: pay.organizationId, code: '2000' } },
          });
          const jNum = await nextDocumentNumber(tx, pay.organizationId, DOC_PREFIXES.JOURNAL_ENTRY);
          await tx.journalEntry.create({
            data: {
              organizationId: pay.organizationId,
              journalNumber: jNum,
              journalDate: pay.paymentDate,
              financialPeriodId: period.id,
              referenceType: 'VENDOR_PAYMENT',
              referenceId: pay.id,
              referenceNumber: pay.paymentNumber,
              sourcePostingKey: `PAY_POST_${pay.id}`,
              description: `Vendor Payment ${pay.paymentNumber} (${pay.referenceNumber})`,
              totalDebitPaise: pay.amountPaise,
              totalCreditPaise: pay.amountPaise,
              status: JournalStatus.POSTED,
              isSystemGenerated: true,
              createdByUserId: req.auth!.userId,
              postedByUserId: req.auth!.userId,
              postedAt: new Date(),
              lines: {
                create: [
                  { accountId: apAcc.id, description: `AP settled - ${pay.paymentNumber}`, debitPaise: pay.amountPaise, creditPaise: 0 },
                  { accountId: pay.accountId, description: `Bank/Cash paid - ${pay.referenceNumber}`, debitPaise: 0, creditPaise: pay.amountPaise },
                ],
              },
            },
          });

          if (pay.vendor) {
            await createOutboxEvent(tx, {
              organizationId: pay.organizationId,
              eventType: 'SEND_EMAIL',
              aggregateType: 'Payment',
              aggregateId: pay.id,
              payload: {
                emailEventType: 'VENDOR_PAYMENT_ADVICE',
                recipient: pay.vendor.email,
                templateName: 'vendor_payment',
                subject: `Payment Advice ${pay.paymentNumber}`,
                htmlContent: `<p>Dear ${pay.vendor.name},</p><p>Payment ${pay.paymentNumber} of ${formatINR(pay.amountPaise)} (Ref: ${pay.referenceNumber}) has been recorded.</p>`,
              },
            });
          }
        }

        return tx.payment.update({
          where: { id: pay.id },
          data: { status: PaymentStatus.POSTED, postedAt: new Date() },
        });
      });

      return sendSuccess(res, posted, 'Payment posted to ledger.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/payments/customer',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        customerId: z.string().uuid(),
        paymentDate: z.string().optional(),
        paymentMethod: z.nativeEnum(PaymentMethod).default(PaymentMethod.BANK_TRANSFER),
        accountId: z.string().uuid(),
        amountPaise: z.number().int().positive(),
        referenceNumber: z.string().min(2),
        notes: z.string().optional(),
        allocations: z.array(z.object({ salesInvoiceId: z.string().uuid(), allocatedPaise: z.number().int().positive() })).min(1),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;

      const totalAllocated = body.allocations.reduce((s, a) => s + a.allocatedPaise, 0);
      if (totalAllocated !== body.amountPaise) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Total allocated amount must equal payment amount.');
      }

      const posted = await prisma.$transaction(async (tx) => {
        const period = await tx.financialPeriod.findFirst({
          where: { organizationId: orgId, status: FinancialPeriodStatus.OPEN },
        });
        if (!period) throw new AppError(400, ERROR_CODES.PERIOD_CLOSED, 'Financial period is closed.');

        for (const alloc of body.allocations) {
          const inv = await tx.salesInvoice.findFirst({
            where: { id: alloc.salesInvoiceId, organizationId: orgId, customerId: body.customerId },
          });
          if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales invoice not found.');
          if (alloc.allocatedPaise > inv.outstandingPaise) {
            throw new AppError(422, ERROR_CODES.PAYMENT_EXCEEDS_OUTSTANDING, 'Payment amount exceeds outstanding invoice balance.');
          }
          const newPaid = inv.paidPaise + alloc.allocatedPaise;
          const newOut = inv.outstandingPaise - alloc.allocatedPaise;
          await tx.salesInvoice.update({
            where: { id: inv.id },
            data: {
              paidPaise: newPaid,
              outstandingPaise: newOut,
              status: newOut === 0 ? SalesInvoiceStatus.PAID : SalesInvoiceStatus.PARTIALLY_PAID,
            },
          });
        }

        const paymentNumber = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.PAYMENT);
        const payDate = body.paymentDate ? new Date(body.paymentDate) : new Date();
        const pay = await tx.payment.create({
          data: {
            organizationId: orgId,
            paymentNumber,
            direction: PaymentDirection.INBOUND_CUSTOMER,
            customerId: body.customerId,
            paymentDate: payDate,
            paymentMethod: body.paymentMethod,
            accountId: body.accountId,
            amountPaise: body.amountPaise,
            referenceNumber: body.referenceNumber,
            notes: body.notes || null,
            status: PaymentStatus.POSTED,
            postedAt: new Date(),
            createdByUserId: req.auth!.userId,
            allocations: { create: body.allocations },
          },
          include: { allocations: true },
        });

        const arAcc = await tx.account.findUniqueOrThrow({
          where: { organizationId_code: { organizationId: orgId, code: '1100' } },
        });
        const jNum = await nextDocumentNumber(tx, orgId, DOC_PREFIXES.JOURNAL_ENTRY);
        await tx.journalEntry.create({
          data: {
            organizationId: orgId,
            journalNumber: jNum,
            journalDate: payDate,
            financialPeriodId: period.id,
            referenceType: 'CUSTOMER_PAYMENT',
            referenceId: pay.id,
            referenceNumber: pay.paymentNumber,
            sourcePostingKey: `CPAY_POST_${pay.id}`,
            description: `Customer Payment ${pay.paymentNumber} (${pay.referenceNumber})`,
            totalDebitPaise: pay.amountPaise,
            totalCreditPaise: pay.amountPaise,
            status: JournalStatus.POSTED,
            isSystemGenerated: true,
            createdByUserId: req.auth!.userId,
            postedByUserId: req.auth!.userId,
            postedAt: new Date(),
            lines: {
              create: [
                { accountId: pay.accountId, description: `Bank/Cash received - ${pay.referenceNumber}`, debitPaise: pay.amountPaise, creditPaise: 0 },
                { accountId: arAcc.id, description: `AR settled - ${pay.paymentNumber}`, debitPaise: 0, creditPaise: pay.amountPaise },
              ],
            },
          },
        });

        return pay;
      });

      return sendSuccess(res, posted, 'Customer payment recorded and posted.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get('/payments/:id/pdf', async (req, res, next) => {
  try {
    const pay = await prisma.payment.findFirst({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      include: { organization: true, vendor: true, customer: true },
    });
    if (!pay) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment not found.');
    const pdf = await generateErpPdfBuffer({
      organizationName: pay.organization.name,
      title: 'PAYMENT VOUCHER',
      documentNumber: pay.paymentNumber,
      dateLabel: pay.paymentDate.toISOString().slice(0, 10),
      metadata: [
        { label: 'Party', value: pay.vendor?.name || pay.customer?.name || 'N/A' },
        { label: 'Method', value: pay.paymentMethod },
        { label: 'Reference', value: pay.referenceNumber },
        { label: 'Status', value: pay.status },
      ],
      columns: [
        { header: 'Description', width: 350 },
        { header: 'Amount', width: 165, align: 'right' },
      ],
      rows: [[`Payment ${pay.paymentNumber} (${pay.referenceNumber})`, formatINR(pay.amountPaise)]],
      totals: [{ label: 'Total Paid', value: formatINR(pay.amountPaise), bold: true }],
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pay.paymentNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
});

// Razorpay Test Payment Link creation
financeRouter.post(
  '/payment-links',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        salesInvoiceId: z.string().uuid(),
        amountPaise: z.number().int().positive(),
        expiresAt: z.string().datetime(),
      });
      const body = schema.parse(req.body);
      const organizationId = req.auth!.organizationId;
      const publicKeyId = getRazorpayTestKeyId();
      const requestedExpiry = new Date(body.expiresAt);
      if (requestedExpiry <= new Date()) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Payment link expiry must be in the future.');
      }

      const result = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${body.salesInvoiceId}::uuid FOR UPDATE`;
        const inv = await tx.salesInvoice.findFirst({
          where: { id: body.salesInvoiceId, organizationId },
          include: { customer: { select: { email: true } } },
        });
        if (!inv) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Sales invoice not found.');
        if (inv.outstandingPaise <= 0) {
          throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'This invoice has no outstanding balance.');
        }
        if (body.amountPaise > inv.outstandingPaise) {
          throw new AppError(422, ERROR_CODES.PAYMENT_EXCEEDS_OUTSTANDING, 'Amount exceeds outstanding invoice balance.');
        }
        if (!inv.customer.email.trim()) {
          throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'The customer does not have an email address configured.');
        }

        const now = new Date();
        const activeLinks = await tx.paymentLink.findMany({
          where: { salesInvoiceId: inv.id, status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
        });
        const reusableLink = activeLinks.find(
          (link) =>
            link.expiresAt > now &&
            link.amountPaise === body.amountPaise &&
            link.customerEmail.toLowerCase() === inv.customer.email.toLowerCase() &&
            Boolean(link.razorpayOrderId && !link.razorpayOrderId.startsWith('order_mock_'))
        );
        if (reusableLink) {
          await tx.paymentLink.updateMany({
            where: { salesInvoiceId: inv.id, status: 'ACTIVE', id: { not: reusableLink.id } },
            data: { status: 'CANCELLED' },
          });
          return {
            link: reusableLink,
            order: {
              id: reusableLink.razorpayOrderId!,
              amount: reusableLink.amountPaise,
              currency: 'INR',
              isTestMode: true,
            },
            reused: true,
          };
        }

        await tx.paymentLink.updateMany({
          where: { salesInvoiceId: inv.id, status: 'ACTIVE' },
          data: { status: 'CANCELLED' },
        });
        const order = await createRazorpayTestOrder({
          amountPaise: body.amountPaise,
          receipt: inv.invoiceNumber,
          notes: { salesInvoiceId: inv.id },
        });
        if (order.id.startsWith('order_mock_')) {
          throw new AppError(
            503,
            ERROR_CODES.DEPENDENCY_UNAVAILABLE,
            'A real Razorpay Test Mode order could not be created.'
          );
        }

        const link = await tx.paymentLink.create({
          data: {
            organizationId,
            token: generateOpaqueToken(24),
            salesInvoiceId: inv.id,
            customerEmail: inv.customer.email,
            amountPaise: body.amountPaise,
            razorpayOrderId: order.id,
            expiresAt: requestedExpiry,
          },
        });
        return { link, order, reused: false };
      }, { maxWait: 10000, timeout: 20000 });

      return sendSuccess(
        res,
        {
          ...result.link,
          publicPath: `/pay/${result.link.token}`,
          publicUrl: new URL(`/pay/${result.link.token}`, env.APP_URL).toString(),
          razorpayOrder: result.order,
          razorpayKeyId: publicKeyId,
          reused: result.reused,
        },
        result.reused ? 'Existing Razorpay Test Mode payment link reused.' : 'Razorpay Test Mode payment link created.',
        result.reused ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/payment-links/:id/send',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const result = await sendPaymentLinkEmail(
        String(req.params.id),
        req.auth!.organizationId,
        req.auth!.userId,
        'SEND',
        getEmailRequestKey(req.headers['idempotency-key'])
      );
      return sendSuccess(res, result, 'Payment link email send requested.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/payment-links/:id/resend',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const result = await sendPaymentLinkEmail(
        String(req.params.id),
        req.auth!.organizationId,
        req.auth!.userId,
        'RESEND',
        getEmailRequestKey(req.headers['idempotency-key'])
      );
      return sendSuccess(res, result, 'Payment link resend requested.');
    } catch (err) {
      next(err);
    }
  }
);

async function sendPaymentLinkEmail(
  paymentLinkId: string,
  organizationId: string,
  requestedByUserId: string,
  action: 'SEND' | 'RESEND',
  requestKey: string
) {
  const link = await prisma.paymentLink.findFirst({
    where: { id: paymentLinkId, organizationId },
    include: {
      salesInvoice: {
        select: {
          invoiceNumber: true,
          outstandingPaise: true,
          customer: { select: { email: true } },
        },
      },
    },
  });
  if (!link) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment link not found.');
  if (
    link.status !== 'ACTIVE' ||
    link.expiresAt <= new Date() ||
    link.amountPaise > link.salesInvoice.outstandingPaise
  ) {
    throw new AppError(409, ERROR_CODES.INVALID_STATE_TRANSITION, 'This payment link is no longer payable.');
  }
  const recipient = link.salesInvoice.customer.email.trim();
  if (!recipient) {
    throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'The customer does not have an email address configured.');
  }
  const latestDelivery = await prisma.emailDeliveryLog.findFirst({
    where: { organizationId, relatedRecordId: link.id, eventType: 'PAYMENT_LINK' },
    orderBy: { createdAt: 'desc' },
    select: { status: true },
  });
  if (latestDelivery?.status === 'SENDING') {
    throw new AppError(
      409,
      ERROR_CODES.INVALID_STATE_TRANSITION,
      'The previous email delivery outcome is uncertain. Verify delivery before trying again.'
    );
  }
  if (
    action === 'SEND' &&
    (latestDelivery?.status === 'ACCEPTED' || latestDelivery?.status === 'DELIVERED')
  ) {
    throw new AppError(
      409,
      ERROR_CODES.INVALID_STATE_TRANSITION,
      'This payment link was already sent. Use the resend action to send it again.'
    );
  }
  if (link.customerEmail !== recipient) {
    await prisma.paymentLink.update({ where: { id: link.id }, data: { customerEmail: recipient } });
  }

  const publicUrl = new URL(`/pay/${link.token}`, env.APP_URL).toString();
  const safeInvoiceNumber = escapeHtml(link.salesInvoice.invoiceNumber);
  const safePublicUrl = escapeHtml(publicUrl);
  const delivery = await sendTransactionalEmail({
    organizationId,
    requestedByUserId,
    idempotencyKey: `payment-link:${link.id}:${action}:${requestKey}`,
    eventType: 'PAYMENT_LINK',
    recipient,
    templateName: 'payment-link',
    subject: `Payment link for invoice ${link.salesInvoice.invoiceNumber}`,
    relatedRecordId: link.id,
    htmlContent: `<p>Please use the secure link below to pay invoice ${safeInvoiceNumber}.</p><p><a href="${safePublicUrl}">Open payment link</a></p>`,
  });
  return {
    paymentLinkId: link.id,
    recipient,
    publicUrl,
    action,
    status: delivery.status,
    error: delivery.error,
    sentAt: new Date().toISOString(),
  };
}

function getEmailRequestKey(header: string | string[] | undefined): string {
  if (typeof header === 'string' && header.trim()) return header.trim();
  return randomUUID();
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character]!;
  });
}

// ============================================================================
// CREDIT NOTES, PERIODS, BUDGETS, RECONCILIATION
// ============================================================================
financeRouter.get('/credit-notes', async (req, res, next) => {
  try {
    const items = await prisma.creditNote.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { customer: { select: { name: true } }, vendor: { select: { name: true } }, lines: true },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/credit-notes',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        creditNoteType: z.nativeEnum(CreditNoteType),
        customerId: z.string().uuid().optional().nullable(),
        vendorId: z.string().uuid().optional().nullable(),
        originalInvoiceId: z.string().uuid(),
        reason: z.string().min(2),
        lines: z.array(z.object({ description: z.string(), quantity: z.number().positive(), unitPaise: z.number().int().positive(), taxPaise: z.number().int().nonnegative().default(0) })).min(1),
      });
      const body = schema.parse(req.body);
      const created = await prisma.$transaction(async (tx) => {
        const creditNoteNumber = await nextDocumentNumber(tx, req.auth!.organizationId, DOC_PREFIXES.CREDIT_NOTE);
        const totalPaise = body.lines.reduce((s, l) => s + Math.round(l.quantity * l.unitPaise) + l.taxPaise, 0);
        return tx.creditNote.create({
          data: {
            organizationId: req.auth!.organizationId,
            creditNoteNumber,
            creditNoteType: body.creditNoteType,
            customerId: body.customerId || null,
            vendorId: body.vendorId || null,
            originalInvoiceId: body.originalInvoiceId,
            creditNoteDate: new Date(),
            reason: body.reason,
            totalPaise,
            lines: {
              create: body.lines.map((l) => ({
                description: l.description,
                quantity: l.quantity,
                unitPaise: l.unitPaise,
                taxPaise: l.taxPaise,
                totalPaise: Math.round(l.quantity * l.unitPaise) + l.taxPaise,
              })),
            },
          },
          include: { lines: true },
        });
      });
      return sendSuccess(res, created, 'Credit note created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get('/periods', async (req, res, next) => {
  try {
    const items = await prisma.financialPeriod.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { startDate: 'desc' },
    });
    return sendSuccess(res, items);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/periods',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        fiscalYear: z.string().min(4),
        startDate: z.string(),
        endDate: z.string(),
        description: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const startDate = new Date(body.startDate);
      const endDate = new Date(body.endDate);
      if (endDate <= startDate) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Period end date must be after start date.');
      }
      const overlap = await prisma.financialPeriod.findFirst({
        where: {
          organizationId: req.auth!.organizationId,
          startDate: { lt: endDate },
          endDate: { gt: startDate },
        },
      });
      if (overlap) {
        throw new AppError(409, ERROR_CODES.CONFLICT, `Financial period overlaps with existing period "${overlap.name}".`);
      }
      const created = await prisma.financialPeriod.create({
        data: {
          organizationId: req.auth!.organizationId,
          name: body.name,
          fiscalYear: body.fiscalYear,
          startDate,
          endDate,
          description: body.description || null,
        },
      });
      return sendSuccess(res, created, 'Financial period created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.post(
  '/periods/:id/close',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const unposted = await prisma.journalEntry.count({
        where: {
          organizationId: req.auth!.organizationId,
          financialPeriodId: String(req.params.id),
          status: { in: [JournalStatus.DRAFT, JournalStatus.PENDING_APPROVAL, JournalStatus.APPROVED] },
        },
      });
      if (unposted > 0) {
        throw new AppError(409, ERROR_CODES.CONFLICT, `Cannot close period: ${unposted} unposted journal(s) remain.`);
      }
      const period = await prisma.financialPeriod.findFirst({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
      });
      if (!period) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Financial period not found.');
      const updated = await prisma.financialPeriod.update({
        where: { id: period.id },
        data: { status: FinancialPeriodStatus.CLOSED, closedAt: new Date(), closedByUserId: req.auth!.userId },
      });
      return sendSuccess(res, updated, 'Financial period closed.');
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.get('/budgets', async (req, res, next) => {
  try {
    const items = await prisma.departmentBudget.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { department: { select: { name: true, code: true } }, branch: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(
      res,
      items.map((b) => ({
        ...b,
        availablePaise: b.allocatedPaise - b.actualPaise - b.committedPaise,
        utilizationPct: b.allocatedPaise > 0 ? Math.round(((b.actualPaise + b.committedPaise) / b.allocatedPaise) * 100) : 0,
      }))
    );
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/budgets',
  requireRoles(UserRole.ERP_ADMIN, UserRole.DEPARTMENT_MANAGER, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        fiscalYear: z.string().min(4),
        branchId: z.string().uuid(),
        departmentId: z.string().uuid(),
        category: z.string().default('OPERATIONAL'),
        allocatedPaise: z.number().int().positive(),
        startDate: z.string(),
        endDate: z.string(),
        description: z.string().optional(),
      });
      const body = schema.parse(req.body);
      const orgId = req.auth!.organizationId;
      const [branch, dept] = await Promise.all([
        prisma.branch.findFirst({ where: { id: body.branchId, organizationId: orgId } }),
        prisma.department.findFirst({ where: { id: body.departmentId, organizationId: orgId } }),
      ]);
      if (!branch || !dept) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected branch or department does not belong to your organization.');
      }
      const created = await prisma.departmentBudget.create({
        data: {
          organizationId: orgId,
          ...body,
          startDate: new Date(body.startDate),
          endDate: new Date(body.endDate),
          status: RecordStatus.ACTIVE,
        },
      });
      return sendSuccess(res, created, 'Department budget created.', 201);
    } catch (err) {
      next(err);
    }
  }
);

financeRouter.patch(
  '/budgets/:id',
  requireRoles(UserRole.ERP_ADMIN, UserRole.DEPARTMENT_MANAGER, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        name: z.string().min(2).optional(),
        allocatedPaise: z.number().int().positive().optional(),
        description: z.string().optional().nullable(),
        status: z.nativeEnum(RecordStatus).optional(),
      });
      const body = schema.parse(req.body);
      const updated = await prisma.departmentBudget.updateMany({
        where: { id: String(req.params.id), organizationId: req.auth!.organizationId },
        data: body,
      });
      if (updated.count === 0) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Department budget not found.');
      return sendSuccess(res, { id: String(req.params.id) }, 'Department budget updated.');
    } catch (err) {
      next(err);
    }
  }
);

// Bank Reconciliation
financeRouter.get('/reconciliation', async (req, res, next) => {
  try {
    const statements = await prisma.bankStatement.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { lines: { orderBy: { transactionDate: 'asc' } } },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });
    return sendSuccess(res, statements);
  } catch (err) {
    next(err);
  }
});

financeRouter.post(
  '/reconciliation/import',
  requireRoles(UserRole.ERP_ADMIN, UserRole.FINANCE_OFFICER),
  async (req, res, next) => {
    try {
      const schema = z.object({
        bankAccountId: z.string().uuid(),
        startDate: z.string(),
        endDate: z.string(),
        csvContent: z.string().min(10),
      });
      const body = schema.parse(req.body);
      const pyResult = await callPythonService<{
        valid: boolean;
        rows: Array<{ transaction_date: string; reference: string; description: string; debit_paise: number; credit_paise: number; closing_paise: number }>;
        errors: Array<{ row: number; message: string }>;
      }>(
        '/internal/v1/import/validate-csv',
        { import_type: 'BANK_STATEMENT', csv_content: body.csvContent },
        res.locals.requestId as string
      );

      let parsedRows = pyResult?.rows ?? [];
      if (!pyResult) {
        const lines = body.csvContent.trim().split(/\r?\n/).slice(1);
        parsedRows = lines.map((line) => {
          const [dt, ref, desc, deb, cred, bal] = line.split(',').map((s) => s.trim());
          return {
            transaction_date: dt,
            reference: ref,
            description: desc,
            debit_paise: Math.round(Number(deb || 0) * 100),
            credit_paise: Math.round(Number(cred || 0) * 100),
            closing_paise: Math.round(Number(bal || 0) * 100),
          };
        });
      }

      if (pyResult && !pyResult.valid) {
        throw new AppError(422, ERROR_CODES.VALIDATION_ERROR, 'Bank statement CSV validation failed.', {
          csv: pyResult.errors.map((e) => `Row ${e.row}: ${e.message}`).join('; '),
        });
      }

      const stmt = await prisma.bankStatement.create({
        data: {
          organizationId: req.auth!.organizationId,
          bankAccountId: body.bankAccountId,
          startDate: new Date(body.startDate),
          endDate: new Date(body.endDate),
          importedBy: req.auth!.userId,
          lines: {
            create: parsedRows.map((r) => ({
              transactionDate: new Date(r.transaction_date),
              reference: r.reference,
              description: r.description,
              debitPaise: r.debit_paise,
              creditPaise: r.credit_paise,
              closingPaise: r.closing_paise,
            })),
          },
        },
        include: { lines: true },
      });

      return sendSuccess(res, stmt, 'Bank statement imported.', 201);
    } catch (err) {
      next(err);
    }
  }
);
