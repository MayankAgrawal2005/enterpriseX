ALTER TABLE "EmailDeliveryLog"
ADD COLUMN "requestedByUserId" UUID,
ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "EmailDeliveryLog_organizationId_idempotencyKey_key"
ON "EmailDeliveryLog"("organizationId", "idempotencyKey");

CREATE INDEX "EmailDeliveryLog_organizationId_relatedRecordId_createdAt_idx"
ON "EmailDeliveryLog"("organizationId", "relatedRecordId", "createdAt");
