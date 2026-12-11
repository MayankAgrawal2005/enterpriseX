ALTER TABLE "OutboxEvent"
ADD COLUMN "lockedAt" TIMESTAMP(3);

CREATE INDEX "OutboxEvent_status_lockedAt_idx"
ON "OutboxEvent"("status", "lockedAt");
