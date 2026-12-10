import {
  AccountStatus,
  AccountType,
  ApprovalTransactionType,
  FinancialPeriodStatus,
  InvitationStatus,
  OrganizationLifecycleStatus,
  Prisma,
  RecordStatus,
  SubscriptionStatus,
  UserRole,
} from '@prisma/client';
import { ERROR_CODES } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { generateOpaqueToken, sha256Hex } from '../../utils/crypto';
import { sendTransactionalEmail } from '../../integrations/brevo';

export interface ProvisionCompanyInput {
  registrationId?: string | null;
  companyName: string;
  legalName?: string | null;
  industry: string;
  companyEmail: string;
  companyPhone: string;
  website?: string | null;
  gstin?: string | null;
  pan?: string | null;
  logoPath?: string | null;
  description?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  pinCode: string;
  country?: string;
  baseCurrency?: string;
  timezone?: string;
  financialYearStartMonth?: number;
  planId: string;
  adminFullName: string;
  adminEmail: string;
  adminPhone?: string | null;
  sendActivationEmail?: boolean;
  actorUserId: string;
  actorRole: UserRole;
  requestId?: string;
}

const DEFAULT_COA: Array<{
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

async function nextPlatformNumber(
  tx: Prisma.TransactionClient,
  prefix: string,
  pad = 4
): Promise<string> {
  await tx.$executeRaw`
    INSERT INTO "PlatformSequence" ("id", "prefix", "lastNumber")
    VALUES (gen_random_uuid(), ${prefix}, 0)
    ON CONFLICT ("prefix") DO NOTHING
  `;
  const updated = await tx.$queryRaw<Array<{ lastNumber: number }>>`
    UPDATE "PlatformSequence"
    SET "lastNumber" = "lastNumber" + 1
    WHERE "prefix" = ${prefix}
    RETURNING "lastNumber"
  `;
  return `${prefix}-${String(updated[0].lastNumber).padStart(pad, '0')}`;
}

function getCurrentFiscalPeriod(startMonth: number) {
  const now = new Date();
  const year = now.getMonth() + 1 >= startMonth ? now.getFullYear() : now.getFullYear() - 1;
  const startDate = new Date(Date.UTC(year, startMonth - 1, 1, 0, 0, 0));
  const endDate = new Date(Date.UTC(year + 1, startMonth - 1, 0, 23, 59, 59));
  const name = `FY ${year}-${String((year + 1) % 100).padStart(2, '0')}`;
  return { name, startDate, endDate };
}

export class OrganizationProvisioningService {
  static async provisionOrganization(input: ProvisionCompanyInput) {
    const normalizedAdminEmail = input.adminEmail.trim().toLowerCase();
    const normalizedCompanyEmail = input.companyEmail.trim().toLowerCase();
    const sendEmail = input.sendActivationEmail ?? true;

    if (input.registrationId) {
      const existingProv = await prisma.companyProvisioningRecord.findUnique({
        where: { registrationId: input.registrationId },
      });
      if (existingProv && existingProv.status === 'COMPLETED') {
        const [existingOrg, existingAdmin] = await Promise.all([
          prisma.organization.findUnique({ where: { id: existingProv.organizationId } }),
          prisma.user.findFirst({
            where: { organizationId: existingProv.organizationId, role: UserRole.ERP_ADMIN },
            select: { id: true, email: true, fullName: true, employeeCode: true, invitationStatus: true },
          }),
        ]);
        if (existingOrg) {
          return {
            organization: existingOrg,
            adminUser: existingAdmin,
            alreadyProvisioned: true,
            emailDelivery: { status: 'ALREADY_PROVISIONED' },
          };
        }
      }
    }

    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: input.planId } });
    if (!plan || plan.status !== RecordStatus.ACTIVE) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Selected subscription plan is invalid or inactive.');
    }

    const existingEmailUser = await prisma.user.findUnique({
      where: { email: normalizedAdminEmail },
    });
    if (existingEmailUser) {
      throw new AppError(
        409,
        ERROR_CODES.DUPLICATE_EMAIL,
        'An account with this administrator email already exists.',
        { adminEmail: 'Administrator email is already registered.' }
      );
    }

    const rawActivationToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawActivationToken);

    const result = await prisma.$transaction(async (tx) => {
      const orgCode = await nextPlatformNumber(tx, 'ORG', 4);
      const fyStartMonth = input.financialYearStartMonth ?? 4;

      const org = await tx.organization.create({
        data: {
          code: orgCode,
          name: input.companyName.trim(),
          legalName: (input.legalName || input.companyName).trim(),
          industry: input.industry.trim(),
          email: normalizedCompanyEmail,
          phone: input.companyPhone.trim(),
          website: input.website?.trim() || null,
          gstin: input.gstin?.trim() || null,
          pan: input.pan?.trim() || null,
          description: input.description?.trim() || null,
          addressLine1: input.addressLine1.trim(),
          addressLine2: input.addressLine2?.trim() || null,
          city: input.city.trim(),
          state: input.state.trim(),
          pinCode: input.pinCode.trim(),
          country: (input.country || 'India').trim(),
          baseCurrency: input.baseCurrency || 'INR',
          timezone: input.timezone || 'Asia/Kolkata',
          financialYearStart: fyStartMonth,
          status: RecordStatus.ACTIVE,
          lifecycleStatus: OrganizationLifecycleStatus.PENDING_ACTIVATION,
        },
      });

      const adminUser = await tx.user.create({
        data: {
          organizationId: org.id,
          employeeCode: 'EMP-0001',
          fullName: input.adminFullName.trim(),
          email: normalizedAdminEmail,
          phone: input.adminPhone?.trim() || null,
          role: UserRole.ERP_ADMIN,
          accountStatus: AccountStatus.INACTIVE,
          invitationStatus: sendEmail ? InvitationStatus.PENDING : InvitationStatus.NOT_SENT,
        },
      });

      if (sendEmail) {
        await tx.staffInvitation.create({
          data: {
            userId: adminUser.id,
            tokenHash,
            status: InvitationStatus.PENDING,
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
          },
        });
      }

      // 26 Default Chart of Accounts (all starting at zero)
      await tx.account.createMany({
        data: DEFAULT_COA.map((a) => ({
          organizationId: org.id,
          code: a.code,
          name: a.name,
          accountType: a.type,
          normalBalance: a.normal,
          isControlAccount: Boolean(a.control),
          allowManualPosting: a.manual ?? true,
          status: RecordStatus.ACTIVE,
        })),
      });

      // 4 Default Units of Measure
      await tx.unitOfMeasure.createMany({
        data: [
          { organizationId: org.id, name: 'Pieces', symbol: 'PCS', allowsFractionalQuantity: false, status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'Kilogram', symbol: 'KG', allowsFractionalQuantity: true, status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'Box', symbol: 'BOX', allowsFractionalQuantity: false, status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'Litre', symbol: 'LTR', allowsFractionalQuantity: true, status: RecordStatus.ACTIVE },
        ],
      });

      // 5 Configurable GST Tax Templates
      await tx.taxRate.createMany({
        data: [
          { organizationId: org.id, name: 'GST 0%', code: 'GST-0', percentage: 0, taxType: 'GST', status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'GST 5%', code: 'GST-5', percentage: 5, taxType: 'GST', status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'GST 12%', code: 'GST-12', percentage: 12, taxType: 'GST', status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'GST 18%', code: 'GST-18', percentage: 18, taxType: 'GST', status: RecordStatus.ACTIVE },
          { organizationId: org.id, name: 'GST 28%', code: 'GST-28', percentage: 28, taxType: 'GST', status: RecordStatus.ACTIVE },
        ],
      });

      // Open Financial Period
      const period = getCurrentFiscalPeriod(fyStartMonth);
      await tx.financialPeriod.create({
        data: {
          organizationId: org.id,
          name: period.name,
          fiscalYear: period.name,
          startDate: period.startDate,
          endDate: period.endDate,
          status: FinancialPeriodStatus.OPEN,
        },
      });

      // Organization-scoped Document Sequences (EMP starts at 1 for EMP-0001)
      const seqDefaults: Array<[string, number]> = [
        ['EMP', 1],
        ['VND', 0],
        ['CUS', 0],
        ['JRN', 0],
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
      await tx.documentSequence.createMany({
        data: seqDefaults.map(([prefix, lastNumber]) => ({
          organizationId: org.id,
          prefix,
          fiscalYear: 'ALL',
          lastNumber,
        })),
      });

      // Inactive Approval Rule templates (do not auto-approve before managers exist)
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
        await tx.approvalRule.create({
          data: {
            organizationId: org.id,
            name: `Default ${txType.replace(/_/g, ' ')} Template`,
            transactionType: txType,
            minAmountPaise: 0,
            maxAmountPaise: null,
            isActive: false,
            description: 'Template inactive until a Department Manager and scope are configured.',
            steps: {
              create: [{ sequence: 1, approverRole: UserRole.DEPARTMENT_MANAGER, requiredApprovals: 1 }],
            },
          },
        });
      }

      // Organization Subscription
      const subNumber = await nextPlatformNumber(tx, 'SUB', 4);
      const now = new Date();
      const nextBilling = new Date(now);
      if (plan.billingInterval === 'YEARLY') {
        nextBilling.setFullYear(nextBilling.getFullYear() + 1);
      } else {
        nextBilling.setMonth(nextBilling.getMonth() + 1);
      }
      await tx.companySubscription.create({
        data: {
          subscriptionNumber: subNumber,
          organizationId: org.id,
          planId: plan.id,
          planNameSnapshot: plan.name,
          pricePaiseSnapshot: plan.pricePaise,
          billingInterval: plan.billingInterval,
          status: SubscriptionStatus.ACTIVE,
          startDate: now,
          nextBillingDate: nextBilling,
        },
      });

      // Provisioning record
      await tx.companyProvisioningRecord.create({
        data: {
          registrationId: input.registrationId || null,
          organizationId: org.id,
          status: 'COMPLETED',
        },
      });

      await tx.platformAuditEvent.create({
        data: {
          actorUserId: input.actorUserId,
          actorEmail: input.adminEmail,
          organizationId: org.id,
          action: 'ORGANIZATION_PROVISIONED',
          entityType: 'Organization',
          entityReference: org.code,
          detailsJson: {
            companyName: org.name,
            adminEmail: adminUser.email,
            planCode: plan.code,
          },
          requestId: input.requestId || 'system',
        },
      });

      return { org, adminUser };
    });

    let emailDelivery: { status: string; error?: string } = { status: 'NOT_REQUESTED' };
    if (sendEmail) {
      if (normalizedAdminEmail.endsWith('@example.com')) {
        emailDelivery = { status: 'SKIPPED_SYNTHETIC_DOMAIN' };
      } else {
        const activationLink = `${env.APP_URL}/activate-account?token=${rawActivationToken}`;
        const emailResult = await sendTransactionalEmail({
          organizationId: result.org.id,
          eventType: 'COMPANY_ADMIN_ACTIVATION',
          recipient: result.adminUser.email,
          templateName: 'company_admin_activation',
          subject: `Activate Your ${result.org.name} EnterpriseX Workspace`,
          htmlContent: `<p>Hello ${result.adminUser.fullName},</p><p>Your company <strong>${result.org.name}</strong> (${result.org.code}) has been approved on EnterpriseX.</p><p>Click <a href="${activationLink}">here</a> to set your password and activate your ERP Administrator account. This link expires in 72 hours.</p>`,
          relatedRecordId: result.adminUser.id,
        });
        if (emailResult.status === 'FAILED') {
          await prisma.user.update({
            where: { id: result.adminUser.id },
            data: { invitationStatus: InvitationStatus.FAILED },
          });
          emailDelivery = { status: 'FAILED', error: emailResult.error };
        } else {
          emailDelivery = { status: emailResult.status };
        }
      }
    }

    return {
      organization: result.org,
      adminUser: result.adminUser,
      alreadyProvisioned: false,
      activationToken: env.NODE_ENV === 'test' ? rawActivationToken : undefined,
      emailDelivery,
    };
  }
}
