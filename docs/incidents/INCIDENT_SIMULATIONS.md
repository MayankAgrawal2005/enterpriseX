# EnterpriseX Incident Simulations & Recovery Playbooks

All simulations are restricted to isolated test/sandbox environments.

1. **Ledger Imbalance Attempt:** Posting a journal with `debit != credit` is rejected with `422 UNBALANCED_JOURNAL` and blocked by PostgreSQL `chk_journal_entry_totals`.
2. **Duplicate Invoice Posting:** Repeated vendor invoice number for same vendor is rejected with `409 DUPLICATE_VENDOR_INVOICE`.
3. **Partial Workflow Failure (Goods Receipt):** Injected failure `AFTER_STOCK_MOVEMENT` inside `postGoodsReceiptAtomic` rolls back stock balance, stock movement, PO received quantity, and journal atomically.
4. **Concurrent Stock Reservation:** Two simultaneous `POST /sales/orders/:id/confirm` requests for 4 units when 5 are available: atomic conditional SQL `UPDATE "InventoryBalance" ... WHERE ("onHandQuantity" - "reservedQuantity") >= qty` guarantees exactly 1 succeeds and 1 receives `409 INSUFFICIENT_STOCK`.
5. **Duplicate Razorpay Webhook:** `PaymentProviderEvent.providerEventId` unique constraint prevents duplicate payment capture.
6. **Redis Unavailable:** Backend degrades gracefully; business transactions commit to PostgreSQL and `OutboxEvent` rows remain durable until Redis/worker recovers.
7. **Python Service Unavailable:** Express falls back to deterministic local TypeScript calculations without halting core ERP posting.
8. **Brevo Email Failure:** Failed email delivery is logged in `EmailDeliveryLog` (`FAILED`) without rolling back issued POs or created staff records.
9. **AI Provider Outage:** Returns `503 DEPENDENCY_UNAVAILABLE` (`AI service is unavailable. Core ERP operations remain available.`) while all ERP modules continue functioning.
10. **Prompt Injection Attempt:** Blocked by input policy guard before reaching AI/tool execution (`400 FORBIDDEN`).
11. **Duplicate Agent Draft Creation:** `AgentRun.idempotencyKey` and `PurchaseRequisition.idempotencyKey` prevent duplicate draft requisitions.
12. **Unauthorized AI Tool Proposal:** Role check in `startReplenishmentAgentRun` blocks unauthorized roles (`403 FORBIDDEN`).
