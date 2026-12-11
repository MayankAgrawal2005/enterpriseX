ALTER TABLE "PurchaseReturnLine"
ADD COLUMN "variantId" UUID;

ALTER TABLE "PurchaseReturnLine"
ADD CONSTRAINT "PurchaseReturnLine_variantId_fkey"
FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SalesReturnLine"
ADD COLUMN "variantId" UUID;

ALTER TABLE "SalesReturnLine"
ADD CONSTRAINT "SalesReturnLine_variantId_fkey"
FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
