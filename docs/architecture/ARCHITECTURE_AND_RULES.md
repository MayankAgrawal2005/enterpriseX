# EnterpriseX Architecture, Accounting & Security Rules

## 1. Purchase-to-Pay Workflow
```mermaid
flowchart LR
  PR["Purchase Requisition (DRAFT -> APPROVED)"] --> PO["Purchase Order (APPROVED -> ISSUED)"]
  PO --> GRN["Goods Receipt (POSTED)\nDr Inventory / Cr GRNI"]
  GRN --> VIN["Vendor Invoice + 3-Way Match\nDr GRNI + Input GST / Cr AP"]
  VIN --> PAY["Vendor Payment (APPROVED -> POSTED)\nDr AP / Cr Bank"]
```

## 2. Order-to-Cash Workflow
```mermaid
flowchart LR
  SO["Sales Order (APPROVED -> CONFIRMED)\nAtomic Stock Reservation"] --> FUL["Fulfillment (PICKED -> PACKED)"]
  FUL --> SHP["Shipment (DISPATCHED)\nDr COGS / Cr Inventory"]
  SHP --> SIN["Sales Invoice (POSTED)\nDr AR / Cr Revenue + Output GST"]
  SIN --> CPAY["Customer Payment\nDr Bank / Cr AR"]
```

## 3. Agentic Procurement Replenishment State Machine
```mermaid
stateDiagram-v2
  [*] --> VALIDATE_USER_SCOPE
  VALIDATE_USER_SCOPE --> FETCH_LOW_STOCK
  FETCH_LOW_STOCK --> FETCH_PENDING_PURCHASE_ORDERS
  FETCH_PENDING_PURCHASE_ORDERS --> ESTIMATE_PURCHASE_COST
  ESTIMATE_PURCHASE_COST --> WAIT_FOR_HUMAN_APPROVAL
  WAIT_FOR_HUMAN_APPROVAL --> CREATE_DRAFT_REQUISITION: Human Approves
  WAIT_FOR_HUMAN_APPROVAL --> CANCELLED: Human Rejects
  CREATE_DRAFT_REQUISITION --> COMPLETE
```

## 4. Accounting & Precision Rules
- All monetary values are stored and computed in **exact integer paise** (`1 INR = 100 paise`).
- Inventory quantities use `Decimal(18, 4)` with perpetual weighted-average valuation.
- Every posted `JournalEntry` enforces `totalDebitPaise === totalCreditPaise` at both application and PostgreSQL constraint levels.
- Posted journals, stock movements, and audit events are immutable; corrections use compensating reversals.

## 5. Error Codes
Standard domain error codes defined in `packages/shared/src/errors.ts`: `INSUFFICIENT_STOCK`, `DUPLICATE_SKU`, `DUPLICATE_EMAIL`, `PO_NOT_APPROVED`, `ALREADY_POSTED`, `EXCEEDS_REMAINING_QUANTITY`, `DUPLICATE_VENDOR_INVOICE`, `INVOICE_EXCEEDS_RECEIPT`, `PRICE_MISMATCH`, `PAYMENT_EXCEEDS_OUTSTANDING`, `UNBALANCED_JOURNAL`, `PERIOD_CLOSED`, `APPROVAL_LIMIT_EXCEEDED`, `SELF_APPROVAL_FORBIDDEN`, `WAREHOUSE_ACCESS_DENIED`, `STALE_VERSION_CONFLICT`.
