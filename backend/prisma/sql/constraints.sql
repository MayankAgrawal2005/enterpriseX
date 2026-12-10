-- EnterpriseX Database Integrity Check Constraints & Immutability Guards

ALTER TABLE "InventoryBalance"
  ADD CONSTRAINT chk_inventory_nonnegative_onhand CHECK ("onHandQuantity" >= 0),
  ADD CONSTRAINT chk_inventory_nonnegative_reserved CHECK ("reservedQuantity" >= 0),
  ADD CONSTRAINT chk_inventory_reserved_lte_onhand CHECK ("reservedQuantity" <= "onHandQuantity");

ALTER TABLE "JournalLine"
  ADD CONSTRAINT chk_journal_line_amounts CHECK (
    ("debitPaise" > 0 AND "creditPaise" = 0) OR
    ("creditPaise" > 0 AND "debitPaise" = 0)
  );

ALTER TABLE "JournalEntry"
  ADD CONSTRAINT chk_journal_entry_totals CHECK ("totalDebitPaise" = "totalCreditPaise");

ALTER TABLE "PurchaseOrderLine"
  ADD CONSTRAINT chk_po_line_qty_positive CHECK ("orderedQuantity" > 0),
  ADD CONSTRAINT chk_po_line_received_nonneg CHECK ("receivedQuantity" >= 0);

ALTER TABLE "SalesOrderLine"
  ADD CONSTRAINT chk_so_line_qty_positive CHECK ("orderedQuantity" > 0),
  ADD CONSTRAINT chk_so_line_dispatched_nonneg CHECK ("dispatchedQuantity" >= 0);
