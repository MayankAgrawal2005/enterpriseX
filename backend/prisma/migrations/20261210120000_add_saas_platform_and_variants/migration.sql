-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrganizationLifecycleStatus" AS ENUM ('PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('FREE', 'MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('SIMPLE', 'VARIABLE');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('PLATFORM_SUBSCRIPTION', 'ORGANIZATION_SALES_INVOICE');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'PLATFORM_SUPER_ADMIN';

-- DropIndex
DROP INDEX "InventoryBalance_organizationId_productId_warehouseId_key";

-- DropIndex
DROP INDEX "StockReservation_salesOrderId_productId_warehouseId_key";

-- AlterTable
ALTER TABLE "GoodsReceiptLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "InventoryBalance" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "activationDate" TIMESTAMP(3),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "industry" TEXT NOT NULL DEFAULT 'General',
ADD COLUMN     "lifecycleStatus" "OrganizationLifecycleStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "suspensionDate" TIMESTAMP(3),
ADD COLUMN     "suspensionReason" TEXT,
ADD COLUMN     "website" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "hasVariants" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "productType" "ProductType" NOT NULL DEFAULT 'SIMPLE';

-- AlterTable
ALTER TABLE "PurchaseOrderLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "PurchaseRequisitionLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "QuotationLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "SalesInvoiceLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "SalesOrderLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "StockAdjustmentLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "StockReservation" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "StockTransferLine" ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "organizationId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "VendorInvoiceLine" ADD COLUMN     "variantId" UUID;

-- CreateTable
CREATE TABLE "ProductAttribute" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAttribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAttributeValue" (
    "id" UUID NOT NULL,
    "attributeId" UUID NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "ProductAttributeValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "variantName" TEXT NOT NULL,
    "attributeValuesJson" JSONB NOT NULL,
    "purchasePricePaise" INTEGER NOT NULL,
    "sellingPricePaise" INTEGER NOT NULL,
    "reorderLevel" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "barcode" TEXT,
    "imageDocumentId" UUID,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSettings" (
    "id" UUID NOT NULL,
    "platformName" TEXT NOT NULL DEFAULT 'EnterpriseX',
    "supportEmail" TEXT NOT NULL DEFAULT 'support@enterprisex.local',
    "supportPhone" TEXT,
    "defaultPlanId" UUID,
    "companyRegistrationEnabled" BOOLEAN NOT NULL DEFAULT true,
    "requireManualApproval" BOOLEAN NOT NULL DEFAULT true,
    "defaultTimezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "defaultCurrency" TEXT NOT NULL DEFAULT 'INR',
    "aiPlatformEnabled" BOOLEAN NOT NULL DEFAULT true,
    "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSequence" (
    "id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PlatformSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "billingInterval" "BillingInterval" NOT NULL DEFAULT 'FREE',
    "pricePaise" INTEGER NOT NULL DEFAULT 0,
    "maxActiveStaff" INTEGER NOT NULL DEFAULT 20,
    "maxActiveBranches" INTEGER NOT NULL DEFAULT 5,
    "maxActiveWarehouses" INTEGER NOT NULL DEFAULT 5,
    "maxActiveProducts" INTEGER NOT NULL DEFAULT 100,
    "maxStorageMb" INTEGER NOT NULL DEFAULT 500,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT true,
    "advancedReportsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanySubscription" (
    "id" UUID NOT NULL,
    "subscriptionNumber" TEXT NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "planNameSnapshot" TEXT NOT NULL,
    "pricePaiseSnapshot" INTEGER NOT NULL,
    "billingInterval" "BillingInterval" NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endDate" TIMESTAMP(3),
    "nextBillingDate" TIMESTAMP(3),
    "paymentStatus" TEXT NOT NULL DEFAULT 'PAID',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanySubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformBillingInvoice" (
    "id" UUID NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "organizationId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "billingPeriod" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "paymentMethod" TEXT,
    "paymentStatus" TEXT NOT NULL DEFAULT 'UNPAID',
    "paidAt" TIMESTAMP(3),
    "transactionReference" TEXT,
    "razorpayOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformBillingInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformPayment" (
    "id" UUID NOT NULL,
    "billingInvoiceId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "purpose" "PaymentPurpose" NOT NULL DEFAULT 'PLATFORM_SUBSCRIPTION',
    "amountPaise" INTEGER NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "providerOrderId" TEXT,
    "providerPayId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'VERIFIED',
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyRegistration" (
    "id" UUID NOT NULL,
    "registrationRef" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "legalName" TEXT,
    "industry" TEXT NOT NULL,
    "otherIndustry" TEXT,
    "companyEmail" TEXT NOT NULL,
    "companyPhone" TEXT NOT NULL,
    "website" TEXT,
    "gstin" TEXT,
    "pan" TEXT,
    "logoDocumentKey" TEXT,
    "description" TEXT,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pinCode" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'India',
    "adminFullName" TEXT NOT NULL,
    "adminEmail" TEXT NOT NULL,
    "adminPhone" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL DEFAULT 'INR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "financialYearStart" INTEGER NOT NULL DEFAULT 4,
    "selectedPlanId" UUID NOT NULL,
    "acceptedTerms" BOOLEAN NOT NULL DEFAULT true,
    "acceptedPrivacy" BOOLEAN NOT NULL DEFAULT true,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING',
    "adminRemarks" TEXT,
    "rejectionReason" TEXT,
    "reviewedByUserId" UUID,
    "reviewedAt" TIMESTAMP(3),
    "provisionedOrgId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyProvisioningRecord" (
    "id" UUID NOT NULL,
    "registrationId" UUID,
    "organizationId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "errorSummary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyProvisioningRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAuditEvent" (
    "id" UUID NOT NULL,
    "actorUserId" UUID,
    "actorEmail" TEXT,
    "action" TEXT NOT NULL,
    "organizationId" UUID,
    "entityType" TEXT NOT NULL,
    "entityReference" TEXT,
    "detailsJson" JSONB,
    "requestId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformNotification" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actionLink" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductAttribute_productId_name_key" ON "ProductAttribute"("productId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAttributeValue_attributeId_value_key" ON "ProductAttributeValue"("attributeId", "value");

-- CreateIndex
CREATE INDEX "ProductVariant_organizationId_productId_idx" ON "ProductVariant"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_organizationId_sku_key" ON "ProductVariant"("organizationId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformSequence_prefix_key" ON "PlatformSequence"("prefix");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPlan_code_key" ON "SubscriptionPlan"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CompanySubscription_subscriptionNumber_key" ON "CompanySubscription"("subscriptionNumber");

-- CreateIndex
CREATE INDEX "CompanySubscription_organizationId_status_idx" ON "CompanySubscription"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingInvoice_invoiceNumber_key" ON "PlatformBillingInvoice"("invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformBillingInvoice_razorpayOrderId_key" ON "PlatformBillingInvoice"("razorpayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformPayment_providerPayId_key" ON "PlatformPayment"("providerPayId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyRegistration_registrationRef_key" ON "CompanyRegistration"("registrationRef");

-- CreateIndex
CREATE INDEX "CompanyRegistration_status_createdAt_idx" ON "CompanyRegistration"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyProvisioningRecord_registrationId_key" ON "CompanyProvisioningRecord"("registrationId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyProvisioningRecord_organizationId_key" ON "CompanyProvisioningRecord"("organizationId");

-- CreateIndex
CREATE INDEX "PlatformAuditEvent_createdAt_idx" ON "PlatformAuditEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryBalance_organizationId_productId_variantId_warehou_key" ON "InventoryBalance"("organizationId", "productId", "variantId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "StockReservation_salesOrderId_productId_variantId_warehouse_key" ON "StockReservation"("salesOrderId", "productId", "variantId", "warehouseId");

-- AddForeignKey
ALTER TABLE "PurchaseRequisitionLine" ADD CONSTRAINT "PurchaseRequisitionLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "InventoryBalance_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockReservation" ADD CONSTRAINT "StockReservation_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationLine" ADD CONSTRAINT "QuotationLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOrderLine" ADD CONSTRAINT "SalesOrderLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorInvoiceLine" ADD CONSTRAINT "VendorInvoiceLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoiceLine" ADD CONSTRAINT "SalesInvoiceLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAttributeValue" ADD CONSTRAINT "ProductAttributeValue_attributeId_fkey" FOREIGN KEY ("attributeId") REFERENCES "ProductAttribute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanySubscription" ADD CONSTRAINT "CompanySubscription_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanySubscription" ADD CONSTRAINT "CompanySubscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBillingInvoice" ADD CONSTRAINT "PlatformBillingInvoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBillingInvoice" ADD CONSTRAINT "PlatformBillingInvoice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "CompanySubscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformPayment" ADD CONSTRAINT "PlatformPayment_billingInvoiceId_fkey" FOREIGN KEY ("billingInvoiceId") REFERENCES "PlatformBillingInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyRegistration" ADD CONSTRAINT "CompanyRegistration_selectedPlanId_fkey" FOREIGN KEY ("selectedPlanId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Partial unique index for Simple products (variantId IS NULL) in InventoryBalance
CREATE UNIQUE INDEX IF NOT EXISTS "InventoryBalance_org_prod_wh_simple_key"
  ON "InventoryBalance"("organizationId", "productId", "warehouseId")
  WHERE "variantId" IS NULL;
